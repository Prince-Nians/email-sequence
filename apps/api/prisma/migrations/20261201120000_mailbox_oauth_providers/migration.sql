-- AlterEnum
-- Additive only: the two new values are for mailboxes signed in with Google or Microsoft. Existing rows are untouched.
ALTER TYPE "MailboxProvider" ADD VALUE 'google';
ALTER TYPE "MailboxProvider" ADD VALUE 'microsoft';
