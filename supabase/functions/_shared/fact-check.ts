/**
 * CAMADA 3 da trava de fatos aprovados: verificação pós-geração.
 *
 * Extrai do texto gerado toda afirmação numérica factual — percentuais,
 * preços (R$), prazos/durações e números "soltos" (quantidades) — e sinaliza
 * as que NÃO aparecem nos fatos aprovados da marca.
 *
 * - Uso na UI (generate-copy / agent-generate): apenas advisory — devolve
 *   `warnings` estruturados, não bloqueia nada.
 * - Uso na automação (automation-generate): com `strict`, qualquer violação
 *   rejeita o texto antes de publicar.
 *
 * Limites conhecidos (documentados de propósito):
 * - Depoimento sem número ("a Maria amou o curso") NÃO é detectado aqui —
 *   depoimento é barrado na Camada 1 (prompt). Esta camada cobre o que é
 *   mecanicamente verificável: números.
 * - Números estruturais do próprio texto (marcadores de lista "1.", "Passo 2",
 *   "Fase 3") são ignorados por heurística; o restante é sinalizado mesmo
 *   quando legítimo (ex.: "9 etapas" vindo do DNA) — por isso o chamador pode
 *   passar `allowTexts` (briefing, DNA) como fonte adicional de números
 *   permitidos.
 */

import type { ApprovedFact } from "./brand-context.ts";
import { approvedFactText } from "./brand-context.ts";

export type NumericClaimKind = "percent" | "currency" | "duration" | "number";

export interface NumericClaim {
  /** Trecho como aparece no texto, ex.: "92%", "R$ 97", "15 dias", "300 alunos" */
  raw: string;
  kind: NumericClaimKind;
  /** Valor numérico normalizado (pt-BR: "1.200,50" -> 1200.5). Durações: ver `durationMinutes`. */
  value: number;
  /** Apenas para kind="duration": duração convertida para minutos (1h = 60, 1 dia = 1440...). */
  durationMinutes?: number;
  /** Unidade como escrita ("dias", "%", "alunos"...), quando houver. */
  unit?: string;
  /** Posição no texto (índice do primeiro caractere). */
  index: number;
}

export interface FactWarning {
  claim: string;
  kind: NumericClaimKind;
  value: number;
  reason: string;
}

export interface FactCheckResult {
  claims: NumericClaim[];
  violations: NumericClaim[];
  warnings: FactWarning[];
  /** true quando nenhuma afirmação numérica ficou fora dos fatos aprovados. */
  ok: boolean;
}

const MULTIPLIERS: Record<string, number> = {
  "mil": 1_000,
  "milhão": 1_000_000,
  "milhões": 1_000_000,
  "bilhão": 1_000_000_000,
  "bilhões": 1_000_000_000,
};

const DURATION_UNITS_MINUTES: Record<string, number> = {
  "minuto": 1,
  "minutos": 1,
  "min": 1,
  "hora": 60,
  "horas": 60,
  "h": 60,
  "dia": 1440,
  "dias": 1440,
  "semana": 10080,
  "semanas": 10080,
  "mês": 43200,
  "meses": 43200,
  "ano": 525600,
  "anos": 525600,
};

/** Prefixos estruturais: o número depois deles é rótulo, não afirmação factual. */
const STRUCTURAL_PREFIXES = [
  "passo", "etapa", "fase", "capítulo", "capitulo", "seção", "secao",
  "bônus", "bonus", "módulo", "modulo", "parte", "nível", "nivel",
  "versão", "versao", "regra", "lei nº", "artigo",
];

/** "1.200,50" -> 1200.5 · "92" -> 92 · "0,5" -> 0.5 */
export function parsePtBrNumber(raw: string): number {
  const cleaned = raw.replace(/\s/g, "");
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : NaN;
}

interface Span {
  start: number;
  end: number;
}

function overlaps(spans: Span[], start: number, end: number): boolean {
  return spans.some((s) => start < s.end && end > s.start);
}

const NUM = String.raw`(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)`;
const MULT = String.raw`(milhões|milhão|bilhões|bilhão|mil)?`;

export function extractNumericClaims(text: string): NumericClaim[] {
  const claims: NumericClaim[] = [];
  const taken: Span[] = [];

  const push = (claim: NumericClaim, start: number, end: number) => {
    claims.push(claim);
    taken.push({ start, end });
  };

  // 1) Percentuais (inclui faixa "40-70%": captura os dois extremos)
  const percentRe = new RegExp(
    `${NUM}\\s*[-–]\\s*${NUM}\\s*(%|por\\s+cento)|${NUM}\\s*(%|por\\s+cento)`,
    "gi",
  );
  // Grupos: 1=NUM inicial da faixa, 2=NUM final da faixa, 3=% da faixa, 4=NUM simples, 5=% simples
  for (const m of text.matchAll(percentRe)) {
    const start = m.index ?? 0;
    if (m[1] && m[2]) {
      push({ raw: m[0], kind: "percent", value: parsePtBrNumber(m[1]), unit: "%", index: start }, start, start + m[0].length);
      const secondStart = start + m[0].indexOf(m[2]);
      push({ raw: `${m[2]}%`, kind: "percent", value: parsePtBrNumber(m[2]), unit: "%", index: secondStart }, start, start + m[0].length);
    } else if (m[4]) {
      push({ raw: m[0], kind: "percent", value: parsePtBrNumber(m[4]), unit: "%", index: start }, start, start + m[0].length);
    }
  }

  // 2) Preços em R$
  const currencyRe = new RegExp(`R\\$\\s*${NUM}\\s*${MULT}`, "gi");
  for (const m of text.matchAll(currencyRe)) {
    const start = m.index ?? 0;
    if (overlaps(taken, start, start + m[0].length)) continue;
    const mult = m[2] ? MULTIPLIERS[m[2].toLowerCase()] : 1;
    push(
      { raw: m[0].trim(), kind: "currency", value: parsePtBrNumber(m[1]) * mult, unit: "R$", index: start },
      start, start + m[0].length,
    );
  }

  // 3) Prazos / durações
  const durationRe = new RegExp(
    `${NUM}\\s*(minutos?|min|horas?|h|dias?|semanas?|meses|mês|anos?)\\b`,
    "gi",
  );
  for (const m of text.matchAll(durationRe)) {
    const start = m.index ?? 0;
    if (overlaps(taken, start, start + m[0].length)) continue;
    const unit = m[2].toLowerCase();
    const per = DURATION_UNITS_MINUTES[unit];
    if (!per) continue;
    // "h" solto colado em palavra (ex.: "24h") é duração; "h" de "https" não casa por causa do \b anterior ao número.
    const value = parsePtBrNumber(m[1]);
    push(
      { raw: m[0].trim(), kind: "duration", value, durationMinutes: value * per, unit, index: start },
      start, start + m[0].length,
    );
  }

  // 4) Números soltos (quantidades): "300 alunos", "10 mil pessoas", "7 dígitos"
  const bareRe = new RegExp(
    `${NUM}\\s*${MULT}\\s*(pessoas|alunos|alunas|clientes|usuários|usuarios|vagas|mulheres|homens|empresas|negócios|negocios|dígitos|digitos|vezes|países|paises|cidades|seguidores|inscritos|vendas)?`,
    "gi",
  );
  for (const m of text.matchAll(bareRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlaps(taken, start, end)) continue;

    // Marcador de lista: "1." / "2)" no início de linha ou após quebra
    const before = text.slice(Math.max(0, start - 3), start);
    const afterChar = text[end] ?? "";
    if ((/(^|\n)\s*$/.test(before) || before.trim() === "") && (afterChar === "." || afterChar === ")")) {
      continue;
    }
    // Colado em palavra/código ("gpt-4o", "v2"): não é afirmação numérica
    if (/[A-Za-zÀ-ÿ]$/.test(before) || /^[A-Za-zÀ-ÿ]/.test(afterChar)) continue;
    // Componente de data ("18/12/2026") ou de versão decimal ("2.0")
    if (afterChar === "/") continue;
    if (afterChar === "." && /^\d/.test(text[end + 1] ?? "")) continue;
    // Rótulo estrutural: "Passo 2", "Fase 3", "Bônus #1", "Passo 2 de 2"...
    const beforeLong = text.slice(Math.max(0, start - 24), start).toLowerCase();
    const labelRe = new RegExp(`(${STRUCTURAL_PREFIXES.join("|")})\\s*#?\\s*$`);
    if (labelRe.test(beforeLong)) continue;
    if (/(passo|etapa|fase|parte)\s+\d+\s+de\s*$/.test(beforeLong)) continue;
    // Parte de data/hora ou de outro número já tratado
    if (/[\d.,/:]$/.test(before)) continue;

    const multWord = m[2]?.toLowerCase();
    const mult = multWord ? MULTIPLIERS[multWord] : 1;
    const value = parsePtBrNumber(m[1]) * mult;
    if (!Number.isFinite(value)) continue;
    push(
      { raw: m[0].trim(), kind: "number", value, unit: m[3]?.toLowerCase(), index: start },
      start, end,
    );
  }

  return claims.sort((a, b) => a.index - b.index);
}

function claimMatchesApproved(claim: NumericClaim, approved: NumericClaim[]): boolean {
  return approved.some((a) => {
    if (claim.kind === "duration" || a.kind === "duration") {
      // Prazo só casa com prazo, comparando a duração já convertida (60 min == 1 hora).
      return claim.kind === "duration" && a.kind === "duration" &&
        Math.abs((claim.durationMinutes ?? 0) - (a.durationMinutes ?? 0)) < 0.001;
    }
    // Percentual/preço/número: casa por valor (ex.: fato "R$ 97" aprova "97" e vice-versa).
    return Math.abs(claim.value - a.value) < 0.001;
  });
}

export interface FactCheckOptions {
  /**
   * Textos adicionais cujos números contam como permitidos (ex.: briefing do
   * usuário e trechos do DNA que o chamador já validou). Não substitui os
   * fatos aprovados — soma a eles.
   */
  allowTexts?: string[];
}

export function checkFacts(
  text: string,
  approvedFacts: ApprovedFact[],
  options: FactCheckOptions = {},
): FactCheckResult {
  const approvedSource = [
    ...approvedFacts.map(approvedFactText),
    ...(options.allowTexts ?? []),
  ].join("\n");
  const approvedClaims = extractNumericClaims(approvedSource);

  const claims = extractNumericClaims(text);
  const violations: NumericClaim[] = [];
  const seen = new Set<string>();
  const warnings: FactWarning[] = [];

  for (const claim of claims) {
    if (claimMatchesApproved(claim, approvedClaims)) continue;
    violations.push(claim);
    const key = `${claim.kind}:${claim.value}:${claim.raw.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      warnings.push({
        claim: claim.raw,
        kind: claim.kind,
        value: claim.value,
        reason: "Afirmação numérica fora dos fatos aprovados da marca",
      });
    }
  }

  return { claims, violations, warnings, ok: violations.length === 0 };
}
