-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "revoked_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "csrf_hash" TEXT,
ADD COLUMN     "last_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN     "onboarding" JSONB;
