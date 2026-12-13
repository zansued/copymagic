export interface EdgeBrandContext {
  brand_identity: Record<string, unknown>;
  brand_voice: Record<string, unknown>;
  target_audience: Record<string, unknown>;
  product_service: Record<string, unknown>;
  credentials: Record<string, unknown>;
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

export function parseBrandContext(value: unknown): EdgeBrandContext | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) throw new Error("brandContext inválido");

  const parsed: Partial<EdgeBrandContext> = {};
  for (const [key] of SECTIONS) {
    const section = value[key];
    if (!isRecord(section)) throw new Error(`brandContext.${key} inválido`);
    parsed[key] = section;
  }
  return parsed as EdgeBrandContext;
}

export function buildBrandContextPrompt(context: EdgeBrandContext | null): string {
  if (!context) return "";

  const sections = SECTIONS.map(([key, title]) =>
    `${title}:\n${JSON.stringify(context[key], null, 2)}`
  ).join("\n\n");

  return `DNA OBRIGATÓRIO DA MARCA VINCULADA:
Use este DNA como contexto prioritário em toda a etapa. A voz, o público-alvo, o produto/serviço e as credenciais abaixo têm prioridade sobre suposições genéricas. Não contradiga nem substitua essas informações; quando um dado não estiver no DNA, mantenha as demais instruções e os dados fornecidos pelo usuário.

${sections}`;
}
