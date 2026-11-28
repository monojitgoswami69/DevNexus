ALTER TABLE "users" ALTER COLUMN "github_id" DROP NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "login_email" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "password_hash" text;
CREATE UNIQUE INDEX IF NOT EXISTS "users_login_email_unique" ON "users" ("login_email");
