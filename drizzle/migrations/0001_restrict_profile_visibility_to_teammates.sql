CREATE OR REPLACE FUNCTION public.user_team_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT team_id
  FROM public.team_members
  WHERE user_id = (select auth.uid())
$$;

REVOKE EXECUTE ON FUNCTION public.user_team_ids() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.user_team_ids() TO authenticated, service_role;

CREATE INDEX team_members_user_id_team_id_idx
  ON public.team_members (user_id, team_id);

DROP POLICY "Users can view profiles of team members" ON public.profiles;

CREATE POLICY "Users can view profiles of team members"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    user_id = (select auth.uid())
    OR user_id IN (
      SELECT tm.user_id
      FROM public.team_members tm
      WHERE tm.team_id IN (SELECT public.user_team_ids())
    )
  );