-- CreateEnum
CREATE TYPE "ChannelKind" AS ENUM ('whatsapp', 'sms');

-- CreateEnum
CREATE TYPE "ChannelProvider" AS ENUM ('myoperator', 'twilio');

-- CreateTable
CREATE TABLE "channel_connections" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "channel" "ChannelKind" NOT NULL,
    "provider" "ChannelProvider" NOT NULL,
    "config" JSONB NOT NULL,
    "last_check_ok" BOOLEAN,
    "last_check_message" TEXT,
    "last_checked_at" TIMESTAMPTZ,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "channel_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_credentials" (
    "connection_id" UUID NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "channel_credentials_pkey" PRIMARY KEY ("connection_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "channel_connections_workspace_id_channel_key" ON "channel_connections"("workspace_id", "channel");

-- AddForeignKey
ALTER TABLE "channel_connections" ADD CONSTRAINT "channel_connections_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_credentials" ADD CONSTRAINT "channel_credentials_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "channel_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
