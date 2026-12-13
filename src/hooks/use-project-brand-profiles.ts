import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import type { ProjectBrandProfile } from "@/lib/project-brand";

const BRAND_FIELDS = "id, name, is_default, brand_identity, brand_voice, target_audience, product_service, credentials";

export function useProjectBrandProfiles() {
  const { user } = useAuth();

  return useQuery<ProjectBrandProfile[]>({
    queryKey: ["project-brand-profiles", user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("brand_profiles")
        .select(BRAND_FIELDS)
        .eq("user_id", user!.id)
        .order("is_default", { ascending: false })
        .order("name");

      if (error) throw error;
      return data ?? [];
    },
  });
}
