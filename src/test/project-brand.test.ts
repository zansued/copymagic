import { describe, expect, it } from "vitest";
import { buildBrandContextPrompt, parseBrandContext } from "../../supabase/functions/_shared/brand-context";
import { toBrandContext, type ProjectBrandProfile } from "@/lib/project-brand";

const profile: ProjectBrandProfile = {
  id: "profile-1",
  name: "Marca Norte",
  is_default: true,
  brand_identity: { mission: "Simplificar vendas" },
  brand_voice: { voice_essence: "Direta e acolhedora" },
  target_audience: { demographics: "Fundadores brasileiros" },
  product_service: { offer_name: "Oferta Norte" },
  credentials: { experience: "10 anos de mercado" },
};

describe("DNA vinculado ao projeto", () => {
  it("envia somente os cinco blocos do DNA, sem metadados do perfil", () => {
    expect(toBrandContext(profile)).toEqual({
      brand_identity: { mission: "Simplificar vendas" },
      brand_voice: { voice_essence: "Direta e acolhedora" },
      target_audience: { demographics: "Fundadores brasileiros" },
      product_service: { offer_name: "Oferta Norte" },
      credentials: { experience: "10 anos de mercado" },
    });
  });

  it("não adiciona prompt de marca quando brandContext está ausente", () => {
    expect(buildBrandContextPrompt(parseBrandContext(undefined))).toBe("");
  });

  it("injeta os cinco blocos e a prioridade obrigatória quando o DNA existe", () => {
    const prompt = buildBrandContextPrompt(parseBrandContext(toBrandContext(profile)));
    expect(prompt).toContain("DNA OBRIGATÓRIO DA MARCA VINCULADA");
    expect(prompt).toContain("têm prioridade sobre suposições genéricas");
    expect(prompt).toContain("Direta e acolhedora");
    expect(prompt).toContain("Fundadores brasileiros");
    expect(prompt).toContain("Oferta Norte");
    expect(prompt).toContain("10 anos de mercado");
  });

  it("rejeita um DNA incompleto em vez de gerar com contexto parcial silencioso", () => {
    expect(() => parseBrandContext({ brand_voice: {} })).toThrow("brandContext.brand_identity inválido");
  });
});
