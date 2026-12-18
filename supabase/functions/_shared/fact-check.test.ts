// Testes da trava de fatos aprovados (Camadas 2 e 3).
// Rodar com: deno test supabase/functions/_shared/fact-check.test.ts
import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { checkFacts, extractNumericClaims, parsePtBrNumber } from "./fact-check.ts";
import { buildApprovedFactsBlock, parseApprovedFacts } from "./brand-context.ts";

const facts = parseApprovedFacts([
  { fact: "Plano Pro", value: "R$ 97/mês", source: "página de planos" },
  "Mais de 40 agentes especializados",
  { fact: "Garantia incondicional", value: "30 dias" },
]);

Deno.test("parsePtBrNumber entende formato pt-BR", () => {
  assertEquals(parsePtBrNumber("1.200,50"), 1200.5);
  assertEquals(parsePtBrNumber("92"), 92);
});

Deno.test("incidente real: '4 minutos por dia' e '92%' são violações", () => {
  const r = checkFacts(
    "Aprenda o método que gera vendas em 4 minutos por dia. 92% dos alunos recomendam!",
    facts,
  );
  assertEquals(r.ok, false);
  assert(r.warnings.some((w) => w.kind === "duration" && w.value === 4));
  assert(r.warnings.some((w) => w.kind === "percent" && w.value === 92));
});

Deno.test("fatos aprovados passam (inclui equivalência 30 dias == 1 mês)", () => {
  const r = checkFacts(
    "O Plano Pro custa R$ 97/mês, tem 40 agentes e garantia de 1 mês.",
    facts,
  );
  assertEquals(r.ok, true, JSON.stringify(r.warnings));
});

Deno.test("lista vazia de fatos = nenhum número permitido", () => {
  const r = checkFacts("Resultados em 15 dias para 300 alunos.", []);
  assertEquals(r.ok, false);
  assertEquals(r.warnings.length, 2);
});

Deno.test("números estruturais não contam (lista, Passo 2, código, data)", () => {
  const r = checkFacts(
    "1. Primeiro ponto\n2. Segundo ponto\nNo Passo 2 de 2, use o gpt-4o. Publicado em 18/12/2026.",
    [],
  );
  assertEquals(r.ok, true, JSON.stringify(r.warnings));
});

Deno.test("faixa percentual extrai os dois extremos", () => {
  const claims = extractNumericClaims("redução de 40-70% comprovada");
  assert(claims.some((c) => c.kind === "percent" && c.value === 40));
  assert(claims.some((c) => c.kind === "percent" && c.value === 70));
});

Deno.test("'10 mil' normaliza para 10000 e casa com o fato aprovado", () => {
  const r = checkFacts("Mais de 10 mil alunos", [{ fact: "Base de 10000 alunos" }]);
  assertEquals(r.ok, true, JSON.stringify(r.warnings));
});

Deno.test("bloco de fatos: vazio proíbe tudo; com fatos, lista os valores", () => {
  assert(buildApprovedFactsBlock([]).includes("NENHUM"));
  assert(buildApprovedFactsBlock(facts).includes("R$ 97/mês"));
});
