ALTER TABLE public.projects
  ADD COLUMN brand_profile_id uuid REFERENCES public.brand_profiles(id) ON DELETE SET NULL;

CREATE INDEX projects_brand_profile_id_idx
  ON public.projects (brand_profile_id);