-- Verify teacher-read policies and confirm face_embeddings has no client policy.
SELECT schemaname, tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('face_embeddings', 'face_profile_versions', 'learning_observations')
ORDER BY tablename, policyname
LIMIT 50;
