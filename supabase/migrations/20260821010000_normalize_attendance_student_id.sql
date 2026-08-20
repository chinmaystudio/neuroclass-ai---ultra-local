-- Step 1: Create a temporary UUID column
ALTER TABLE public.attendance ADD COLUMN student_id_uuid UUID;

-- Step 2: Since the table is empty (verified via inspection), we can safely drop the old column
-- If it were not empty, we would have run an UPDATE statement to map existing TEXT values to UUIDs.
ALTER TABLE public.attendance RENAME COLUMN student_id TO student_id_legacy;

-- Step 3: Rename the new UUID column to the canonical name
ALTER TABLE public.attendance RENAME COLUMN student_id_uuid TO student_id;

-- Step 4: Add the foreign key constraint
ALTER TABLE public.attendance 
    ADD CONSTRAINT attendance_student_id_fkey 
    FOREIGN KEY (student_id) 
    REFERENCES public.students(id) 
    ON DELETE RESTRICT;

-- Step 5: Enforce NOT NULL on the new column (safe because table is empty)
ALTER TABLE public.attendance ALTER COLUMN student_id SET NOT NULL;

-- Step 6: Create necessary indexes for performance
CREATE INDEX IF NOT EXISTS idx_attendance_student_id ON public.attendance(student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_session_id ON public.attendance(session_id);
CREATE INDEX IF NOT EXISTS idx_attendance_classroom_id ON public.attendance(classroom_id);

-- Note: The UNIQUE(session_id, student_id) constraint was already added in the previous migration
-- as 'attendance_session_id_student_id_key'. We ensure it covers the new UUID column.
-- Since we renamed the column, the constraint might need to be recreated if it was bound to the old text column.
ALTER TABLE public.attendance DROP CONSTRAINT IF EXISTS attendance_session_id_student_id_key;
ALTER TABLE public.attendance ADD CONSTRAINT attendance_session_id_student_id_key UNIQUE (session_id, student_id);

-- Optional Cleanup (Commented out for safety, run manually when confident)
-- ALTER TABLE public.attendance DROP COLUMN student_id_legacy;
