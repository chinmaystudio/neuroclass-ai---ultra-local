-- Remaining biometric RLS hardening.
-- face_embeddings intentionally has no authenticated policy: only the Supabase
-- service role used by trusted backend jobs can read or write vectors.
ALTER TABLE public.face_embeddings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.face_profile_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Teachers read classroom face profile versions" ON public.face_profile_versions;
CREATE POLICY "Teachers read classroom face profile versions"
  ON public.face_profile_versions
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.face_profiles fp
      JOIN public.classrooms c ON c.id = fp.classroom_id
      WHERE fp.id = face_profile_versions.profile_id
        AND c.user_id::text = auth.uid()::text
    )
  );

ALTER TABLE public.learning_observations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Teachers read classroom learning observations" ON public.learning_observations;
CREATE POLICY "Teachers read classroom learning observations"
  ON public.learning_observations
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.face_profiles fp
      JOIN public.classrooms c ON c.id = fp.classroom_id
      WHERE fp.id = learning_observations.profile_id
        AND c.user_id::text = auth.uid()::text
    )
  );
