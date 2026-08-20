-- Verification Script: Ensure attendance student_id normalization was successful

-- 1. Check for any unmatched legacy IDs (should be 0)
SELECT COUNT(*) as unmatched_legacy_records
FROM public.attendance
WHERE student_id_legacy IS NOT NULL AND student_id IS NULL;

-- 2. Check for orphan student references (should be 0)
SELECT COUNT(*) as orphan_references
FROM public.attendance a
LEFT JOIN public.students s ON a.student_id = s.id
WHERE s.id IS NULL;

-- 3. Check for duplicate session/student final attendance (should be 0)
SELECT session_id, student_id, COUNT(*)
FROM public.attendance
WHERE session_id IS NOT NULL
GROUP BY session_id, student_id
HAVING COUNT(*) > 1;

-- 4. Verify foreign key constraints exist
SELECT
    tc.table_name, 
    kcu.column_name, 
    ccu.table_name AS foreign_table_name,
    ccu.column_name AS foreign_column_name 
FROM 
    information_schema.table_constraints AS tc 
    JOIN information_schema.key_column_usage AS kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_name IN ('attendance', 'face_profiles', 'face_embeddings', 'attendance_observations');
