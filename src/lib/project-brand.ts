import type { Json } from "@/integrations/supabase/types";

export interface BrandContext {
  brand_identity: Json;
  brand_voice: Json;
  target_audience: Json;
  product_service: Json;
  credentials: Json;
}

export interface ProjectBrandProfile extends BrandContext {
  id: string;
  name: string;
  is_default: boolean;
}

export function toBrandContext(profile: ProjectBrandProfile): BrandContext {
  return {
    brand_identity: profile.brand_identity,
    brand_voice: profile.brand_voice,
    target_audience: profile.target_audience,
    product_service: profile.product_service,
    credentials: profile.credentials,
  };
}
