-- Dossiers militaires : une entrée devient une affaire (en cours ou close) avec son fil de messages
-- (rédigés sur le site ou importés de Discord) et ses captures d'écran (stockage privé).
CREATE TYPE "MilitaryRecordStatus" AS ENUM ('open', 'closed');

ALTER TABLE "MilitaryRecordEntry" ADD COLUMN "status" "MilitaryRecordStatus" NOT NULL DEFAULT 'closed';

CREATE TABLE "MilitaryRecordMessage" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorName" VARCHAR(100),
    "body" VARCHAR(4000),
    "discordMessageId" VARCHAR(30),
    "discordChannelId" VARCHAR(30),
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MilitaryRecordMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MilitaryRecordMessage_entryId_discordMessageId_key" ON "MilitaryRecordMessage"("entryId", "discordMessageId");
CREATE INDEX "MilitaryRecordMessage_entryId_postedAt_idx" ON "MilitaryRecordMessage"("entryId", "postedAt");
CREATE INDEX "MilitaryRecordMessage_authorId_idx" ON "MilitaryRecordMessage"("authorId");
ALTER TABLE "MilitaryRecordMessage" ADD CONSTRAINT "MilitaryRecordMessage_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "MilitaryRecordEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MilitaryRecordMessage" ADD CONSTRAINT "MilitaryRecordMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "MilitaryRecordAttachment" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MilitaryRecordAttachment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MilitaryRecordAttachment_storageKey_key" ON "MilitaryRecordAttachment"("storageKey");
CREATE INDEX "MilitaryRecordAttachment_messageId_position_idx" ON "MilitaryRecordAttachment"("messageId", "position");
ALTER TABLE "MilitaryRecordAttachment" ADD CONSTRAINT "MilitaryRecordAttachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "MilitaryRecordMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
