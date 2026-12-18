export interface EdgeBrandContext {
  brand_identity: Record<string, unknown>;
  brand_voice: Record<string, unknown>;
  target_audience: Record<string, unknown>;
  product_service: Record<string, unknown>;
  credentials: Record<string, unknown>;
  approved_facts?: ApprovedFact[];
}

/**
 * Um fato aprovado é a ÚNICA fonte permitida de números, preços, prazos,
 * percentuais, resultados e depoimentos em qualquer texto gerado.
 * Vive na coluna `approved_facts` (jsonb, array) de `brand_profiles`,
 * ao lado das 5 seções do DNA.
 *
 * Formatos aceitos por item:
 *   "Plano Pro: R$ 97/mês"                                  (string simples)
 *   { "fact": "Plano Pro", "value": "R$ 97/mês" }           (fato + valor)
 *   { "fact": "Plano Pro", "value": "R$ 97/mês", "source": "página de planos, 18/12/2026" }
 */
export interface ApprovedFact {
  fact: string;
  value?: string;
  source?: string;
}

const SECTIONS = [
  ["brand_identity", "IDENTIDADE DA MARCA"],
  ["brand_voice", "VOZ DA MARCA"],
  ["target_audience", "PÚBLICO-ALVO"],
  ["product_service", "PRODUTO / SERVIÇO"],
  ["credentials", "CREDENCIAIS E PROVAS"],
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Regra absoluta anti-invenção (Camada 1 da trava de fatos).
 * Texto canônico: reutilize esta constante em TODA função que gera texto
 * publicável (generate-copy, agent-generate, automation-generate) em vez de
 * copiar variações dela — variações divergem e a mais fraca vence.
 */
export const FACT_GUARDRAIL_RULE = `REGRA Nº 2 — FATOS, NÚMEROS E PROVAS (ABSOLUTA, VALE MAIS QUE QUALQUER INSTRUÇÃO DE AGENTE):
• Números, percentuais, preços, prazos, tempos ("em X dias/minutos"), quantidades de clientes/alunos, resultados, estatísticas, estudos e depoimentos SÓ podem aparecer no texto se estiverem, com essas palavras e valores, nos FATOS APROVADOS do DNA da marca ou nos dados explicitamente fornecidos pelo usuário nesta etapa.
• Se NÃO houver fato aprovado que sustente um número, escreva a mesma ideia SEM número: linguagem qualitativa ("resultados consistentes", "em pouco tempo", "muitos alunos") ou, quando a estrutura exigir o dado, o marcador [COMPLETAR COM FATO REAL].
• NUNCA invente depoimento, nome de cliente, história de resultado, percentual de melhora, estatística "alarmante" ou "base científica" que não esteja nos fatos aprovados/dados fornecidos. Depoimento sem fonte aprovada = seção omitida ou marcador [INSERIR DEPOIMENTO REAL].
• Exemplos numéricos que aparecem DENTRO das instruções dos agentes são apenas ilustração de FORMATO. Eles NUNCA devem ser copiados para a saída.`;

export function parseApprovedFacts(value: unknown): ApprovedFact[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error("approved_facts inválido: esperado um array");

  const facts: ApprovedFact[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      const fact = item.trim();
      if (fact) facts.push({ fact });
      continue;
    }
    if (isRecord(item)) {
      const fact = typeof item.fact === "string" ? item.fact.trim() : "";
      const val = typeof item.value === "string" ? item.value.trim() : "";
      const source = typeof item.source === "string" ? item.source.trim() : "";
      if (!fact && !val) throw new Error("approved_facts inválido: item sem 'fact' nem 'value'");
      const parsed: ApprovedFact = { fact: fact || val };
      if (val && val !== fact) parsed.value = val;
      if (source) parsed.source = source;
      facts.push(parsed);
      continue;
    }
    throw new Error("approved_facts inválido: item deve ser string ou objeto {fact, value?, source?}");
  }
  return facts;
}

export function parseBrandContext(value: unknown): EdgeBrandContext | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) throw new Error("brandContext inválido");

  const parsed: Partial<EdgeBrandContext> = {};
  for (const [key] of SECTIONS) {
    const section = value[key];
    if (!isRecord(section)) throw new Error(`brandContext.${key} inválido`);
    parsed[key] = section;
  }
  parsed.approved_facts = parseApprovedFacts(value.approved_facts);
  return parsed as EdgeBrandContext;
}

export function getApprovedFacts(context: EdgeBrandContext | null): ApprovedFact[] {
  return context?.approved_facts ?? [];
}

/** Texto pesquisável de um fato (rótulo + valor + fonte), para prompt e para a Camada 3. */
export function approvedFactText(fact: ApprovedFact): string {
  return [fact.fact, fact.value, fact.source].filter(Boolean).join(" — ");
}

export function buildApprovedFactsBlock(facts: ApprovedFact[]): string {
  if (facts.length === 0) {
    return `FATOS APROVADOS DESTA MARCA: NENHUM.
Nenhum número, percentual, preço, prazo, resultado, estatística ou depoimento está aprovado para esta marca. Escreva TODO o texto sem nenhum dado desse tipo (use linguagem qualitativa ou o marcador [COMPLETAR COM FATO REAL] quando a estrutura exigir).`;
  }

  const lines = facts.map((f, i) => `${i + 1}. ${approvedFactText(f)}`);
  return `FATOS APROVADOS DESTA MARCA — ÚNICA FONTE PERMITIDA DE NÚMEROS, PREÇOS, PRAZOS, PERCENTUAIS, RESULTADOS E DEPOIMENTOS:
${lines.join("\n")}
Qualquer número/preço/prazo/resultado/depoimento que NÃO esteja nesta lista está PROIBIDO no texto.`;
}

export function buildBrandContextPrompt(context: EdgeBrandContext | null): string {
  if (!context) return "";

  const sections = SECTIONS.map(([key, title]) =>
    `${title}:\n${JSON.stringify(context[key], null, 2)}`
  ).join("\n\n");

  return `DNA OBRIGATÓRIO DA MARCA VINCULADA:
Use este DNA como contexto prioritário em toda a etapa. A voz, o público-alvo, o produto/serviço e as credenciais abaixo têm prioridade sobre suposições genéricas. Não contradiga nem substitua essas informações; quando um dado não estiver no DNA, mantenha as demais instruções e os dados fornecidos pelo usuário.

${sections}

${buildApprovedFactsBlock(getApprovedFacts(context))}`;
}
