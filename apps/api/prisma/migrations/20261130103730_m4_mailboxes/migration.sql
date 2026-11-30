-- CreateEnum
CREATE TYPE "MailboxProvider" AS ENUM ('smtp_imap');

-- CreateEnum
CREATE TYPE "MailSecurity" AS ENUM ('ssl', 'starttls');

-- CreateTable
CREATE TABLE "mailboxes" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "provider" "MailboxProvider" NOT NULL DEFAULT 'smtp_imap',
    "email" TEXT NOT NULL,
    "from_name" TEXT,
    "daily_limit" INTEGER NOT NULL DEFAULT 30,
    "smtp_host" TEXT NOT NULL,
    "smtp_port" INTEGER NOT NULL,
    "smtp_security" "MailSecurity" NOT NULL,
    "smtp_username" TEXT NOT NULL,
    "imap_host" TEXT NOT NULL,
    "imap_port" INTEGER NOT NULL,
    "imap_security" "MailSecurity" NOT NULL,
    "imap_username" TEXT NOT NULL,
    "last_check_ok" BOOLEAN NOT NULL DEFAULT false,
    "last_check_message" TEXT,
    "last_checked_at" TIMESTAMPTZ,
    "paused_at" TIMESTAMPTZ,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "mailboxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mailbox_credentials" (
    "mailbox_id" UUID NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "mailbox_credentials_pkey" PRIMARY KEY ("mailbox_id")
);

-- CreateIndex
CREATE INDEX "mailboxes_workspace_id_deleted_at_idx" ON "mailboxes"("workspace_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "mailboxes_workspace_id_email_key" ON "mailboxes"("workspace_id", "email");

-- AddForeignKey
ALTER TABLE "mailboxes" ADD CONSTRAINT "mailboxes_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mailbox_credentials" ADD CONSTRAINT "mailbox_credentials_mailbox_id_fkey" FOREIGN KEY ("mailbox_id") REFERENCES "mailboxes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
