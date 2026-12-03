-- Events et campagnes (pôle Orga event).
CREATE TYPE "CampaignDocumentKind" AS ENUM ('report', 'strategy');

CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(4000),
    "imageKey" TEXT,
    "mapKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Campaign_name_key" ON "Campaign"("name");

CREATE TABLE "CampaignDocument" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "kind" "CampaignDocumentKind" NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "url" VARCHAR(500) NOT NULL,
    "membersOnly" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "CampaignDocument_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CampaignDocument_campaignId_position_idx" ON "CampaignDocument"("campaignId", "position");
ALTER TABLE "CampaignDocument" ADD CONSTRAINT "CampaignDocument_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Event" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(4000),
    "startsAt" TIMESTAMP(3) NOT NULL,
    "imageKey" TEXT,
    "scoreboardKey" TEXT,
    "videoUrl" VARCHAR(500),
    "documentTitle" VARCHAR(120),
    "documentUrl" VARCHAR(500),
    "documentMembersOnly" BOOLEAN NOT NULL DEFAULT true,
    "campaignId" TEXT,
    "campaignPosition" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Event_startsAt_idx" ON "Event"("startsAt");
CREATE INDEX "Event_campaignId_campaignPosition_idx" ON "Event"("campaignId", "campaignPosition");
ALTER TABLE "Event" ADD CONSTRAINT "Event_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "EventParticipant" (
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "EventParticipant_pkey" PRIMARY KEY ("eventId","userId")
);
CREATE INDEX "EventParticipant_userId_idx" ON "EventParticipant"("userId");
ALTER TABLE "EventParticipant" ADD CONSTRAINT "EventParticipant_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventParticipant" ADD CONSTRAINT "EventParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
