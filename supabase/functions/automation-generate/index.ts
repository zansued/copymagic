/**
 * automation-generate — endpoint dedicado para automação externa (n8n).
 *
 * Por que existe: até aqui a única credencial chamável era o JWT de usuário
 * logado. Guardar/renovar refresh token de usuário no n8n é frágil e, por
 * causa da sessão única (use-auth), derrubaria a UI do dono da conta.
 * Esta função usa um segredo próprio de serviço e devolve JSON (sem SSE).
 *
 * Contrato:
 *   POST /functions/v1/automation-generate
 *   Header: x-automation-key: <AUTOMATION_API_KEY>   (segredo do Supabase)
 *   Body JSON:
 *     {
 *       "brand_profile_id": "uuid do DNA (obrigatório)",
 *       "brief": "o que gerar, com os dados desta peça (obrigatório)",
 *       "task": "tipo da peça, ex.: 'legenda de post' (opcional)",
 *       "agent": "nome/estilo do agente desejado (opcional)",
 *       "platform": "facebook | instagram | ... (opcional)",
 *       "provider": "deepseek | openai (opcional, padrão deepseek)",
 *       "max_words": 250 (opcional, 30–1000),
 *       "strict": false (opcional)
 *     }
 *   Resposta 200:
 *     { "text": "...", "warnings": [...], "rejected": false,
 *       "model": "...", "provider": "..." }
 *   Com "strict": true, se a Camada 3 encontrar número fora dos fatos
 *   aprovados: { "text": "", "warnings": [...], "rejected": true, ... }.
 *
 * Segurança:
 * - verify_jwt = false no config.toml DE PROPÓSITO: o chamador (n8n) não tem
 *   JWT do Supabase; o gateway rejeitaria antes da função rodar. A autenticação
 *   é o header x-automation-key, comparado em tempo constante (via hash).
 *   Sem AUTOMATION_API_KEY configurada, a função responde 500 e não gera nada.
 * - O DNA é lido no SERVIDOR com service role a partir de brand_profile_id —
 *   o chamador nunca monta nem envia o DNA (fecha o problema A3 da revisão).
 * - Trava de fatos completa: Camada 1 (prompt), Camada 2 (approved_facts do
 *   banco) e Camada 3 (checkFacts pós-geração) sempre ativas.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  type ApprovedFact,
  buildBrandContextPrompt,
  type EdgeBrandContext,
  FACT_GUARDRAIL_RULE,
  parseApprovedFacts,
} from "../_shared/brand-context.ts";
import { checkFacts } from "../_shared/fact-check.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-automation-key",
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparação em tempo constante: hasheia os dois lados e compara os hex (mesmo tamanho). */
async function automationKeyMatches(provided: string | null, expected: string): Promise<boolean> {
  if (!provided) return false;
  const [a, b] = await Promise.all([sha256Hex(provided), sha256Hex(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitize(text: string, maxLen: number): string {
  return text.replace(/[<>{}]/g, "").slice(0, maxLen).trim();
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json(405, { error: "Método não permitido" });
  }

  try {
    // ─── Auth por chave de automação ───
    const expectedKey = Deno.env.get("AUTOMATION_API_KEY");
    if (!expectedKey) {
      console.error("AUTOMATION_API_KEY não configurada");
      return json(500, { error: "Endpoint de automação não configurado no servidor" });
    }
    const providedKey = req.headers.get("x-automation-key");
    if (!(await automationKeyMatches(providedKey, expectedKey))) {
      return json(401, { error: "Unauthorized" });
    }

    // ─── Entrada ───
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return json(400, { error: "JSON inválido" });
    }

    const brandProfileId = typeof body.brand_profile_id === "string" ? body.brand_profile_id.trim() : "";
    if (!brandProfileId) return json(400, { error: "brand_profile_id é obrigatório" });

    const brief = typeof body.brief === "string" ? body.brief.trim() : "";
    if (!brief) return json(400, { error: "brief é obrigatório" });
    if (brief.length > 20000) return json(400, { error: "brief muito longo (máximo 20.000 caracteres)" });

    const task = typeof body.task === "string" ? sanitize(body.task, 500) : "";
    const agent = typeof body.agent === "string" ? sanitize(body.agent, 200) : "";
    const platform = typeof body.platform === "string" ? sanitize(body.platform, 50) : "";
    const provider = typeof body.provider === "string" ? body.provider : "deepseek";
    if (!["openai", "deepseek"].includes(provider)) {
      return json(400, { error: "Provider inválido" });
    }
    const strict = body.strict === true;
    const maxWords = Math.min(Math.max(Number(body.max_words) || 250, 30), 1000);

    // ─── DNA no servidor (service role) ───
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: profile, error: profileErr } = await supabaseAdmin
      .from("brand_profiles")
      .select("*")
      .eq("id", brandProfileId)
      .single();

    if (profileErr || !profile) {
      return json(404, { error: "Perfil de marca não encontrado" });
    }

    // Montagem defensiva: seção ausente/malformada vira {} e fatos viram [] —
    // para a automação, o padrão seguro é "sem fato aprovado", nunca quebrar.
    let approvedFacts: ApprovedFact[] = [];
    try {
      approvedFacts = parseApprovedFacts(profile.approved_facts);
    } catch (factsErr) {
      console.error("approved_facts inválido no perfil", brandProfileId, factsErr);
      approvedFacts = [];
    }

    const brandContext: EdgeBrandContext = {
      brand_identity: isRecord(profile.brand_identity) ? profile.brand_identity : {},
      brand_voice: isRecord(profile.brand_voice) ? profile.brand_voice : {},
      target_audience: isRecord(profile.target_audience) ? profile.target_audience : {},
      product_service: isRecord(profile.product_service) ? profile.product_service : {},
      credentials: isRecord(profile.credentials) ? profile.credentials : {},
      approved_facts: approvedFacts,
    };
    const brandPrompt = buildBrandContextPrompt(brandContext);

    // ─── Prompt ───
    const systemPrompt = `Você é o motor de copy do CopyEngine PRO, gerando conteúdo para publicação AUTOMÁTICA, sem revisão humana, em nome da marca abaixo. Por isso, precisão factual vale mais que impacto: na dúvida entre uma frase forte com número inventado e uma frase forte sem número, escolha a sem número.

${brandPrompt}

${FACT_GUARDRAIL_RULE}

INSTRUÇÕES DA TAREFA:
- Tipo de peça: ${task || "conteúdo definido no briefing"}
${agent ? `- Estilo/agente de referência: ${agent}\n` : ""}${platform ? `- Plataforma de destino: ${platform} — formate o texto pronto para publicar nela (parágrafos curtos, sem títulos em markdown, sem aspas ao redor do texto).\n` : ""}- Entregue APENAS o texto final, sem introduções, sem explicações, sem comentários sobre o processo.
- Limite aproximado: ${maxWords} palavras.
- Idioma: português brasileiro, salvo se o DNA indicar outro.`;

    // ─── Chamada de IA (sem streaming, com timeout) ───
    const apiKey = provider === "openai"
      ? Deno.env.get("OPENAI_API_KEY")
      : Deno.env.get("DEEPSEEK_API_KEY");
    if (!apiKey) {
      return json(500, { error: `API key para ${provider} não configurada` });
    }
    const apiUrl = provider === "openai"
      ? "https://api.openai.com/v1/chat/completions"
      : "https://api.deepseek.com/v1/chat/completions";
    const model = provider === "openai" ? "gpt-4o-mini" : "deepseek-chat";

    let aiResponse: Response;
    try {
      aiResponse = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          stream: false,
          temperature: 0.5,
          max_tokens: 4096,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: `BRIEFING DA PEÇA:\n${brief}` },
          ],
        }),
        signal: AbortSignal.timeout(60000),
      });
    } catch (fetchErr) {
      console.error("Falha/timeout na chamada de IA:", fetchErr);
      return json(502, { error: "Erro na API de IA" });
    }

    if (!aiResponse.ok) {
      console.error("AI API error:", aiResponse.status, await aiResponse.text());
      return json(502, { error: "Erro na API de IA" });
    }

    const completion = await aiResponse.json();
    const text = (completion?.choices?.[0]?.message?.content ?? "").trim();
    if (!text) {
      return json(502, { error: "A IA não retornou texto" });
    }

    // ─── Camada 3: verificação pós-geração ───
    // Números vindos do briefing contam como "dados fornecidos pelo usuário
    // nesta etapa" (mesma regra do prompt) — o resto precisa estar nos fatos.
    const check = checkFacts(text, approvedFacts, { allowTexts: [brief, task] });

    // Registro de uso (best effort: nunca derruba a resposta)
    try {
      await supabaseAdmin.from("usage_events").insert({
        scope_type: "automation",
        scope_id: brandProfileId,
      });
    } catch (usageErr) {
      console.error("Falha ao registrar usage_event de automação:", usageErr);
    }

    if (strict && !check.ok) {
      return json(200, {
        text: "",
        warnings: check.warnings,
        rejected: true,
        model,
        provider,
      });
    }

    return json(200, {
      text,
      warnings: check.warnings,
      rejected: false,
      model,
      provider,
    });
  } catch (err) {
    console.error("automation-generate error:", err);
    return json(500, { error: "Erro interno" });
  }
});
