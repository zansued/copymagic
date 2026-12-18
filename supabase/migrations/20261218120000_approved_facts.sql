-- Camada 2 da trava anti-invenção: fatos aprovados no DNA de marca.
-- Lista estruturada (jsonb, array) ao lado das 5 seções atuais do DNA.
-- Cada item: "texto do fato" ou {"fact": "...", "value": "...", "source": "..."}.
-- É a ÚNICA fonte permitida de números, preços, prazos, percentuais,
-- resultados e depoimentos nas gerações (ver _shared/brand-context.ts).
-- Array vazio = nenhum número factual permitido para a marca.
ALTER TABLE public.brand_profiles
  ADD COLUMN IF NOT EXISTS approved_facts JSONB NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.brand_profiles.approved_facts IS
  'Fatos aprovados da marca (valor + fonte). Única fonte permitida de números/preços/prazos/resultados/depoimentos nas copies geradas. [] = nenhum número permitido.';
