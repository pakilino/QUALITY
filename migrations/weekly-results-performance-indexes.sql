-- Apply only during the separately approved deployment.
-- Run each statement outside an explicit transaction because CONCURRENTLY is used.
CREATE INDEX CONCURRENTLY IF NOT EXISTS ct_students_class_name_full_name_weekly_idx
  ON ct_students (class_name, full_name);

CREATE INDEX CONCURRENTLY IF NOT EXISTS ct_assessments_weekly_lookup_idx
  ON ct_assessments (class_name, year, term, set_no, id DESC)
  WHERE category = 'Weekly Tests';

-- ct_marks already has a unique (assessment_id, student_id) index,
-- which supports the optimized assessment-to-marks join; no duplicate index is added.
