ALTER TABLE "indexes" ADD COLUMN IF NOT EXISTS "analysis_run_id" text;
ALTER TABLE "indexes" ADD COLUMN IF NOT EXISTS "analysis_revision" integer DEFAULT 0 NOT NULL;
ALTER TABLE "indexes" ADD COLUMN IF NOT EXISTS "analysis_job_id" text;
