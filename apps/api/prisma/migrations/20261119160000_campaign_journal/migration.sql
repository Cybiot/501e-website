-- Journal des campagnes : éditions (image, titre, description, date de parution).
CREATE TABLE "CampaignJournal" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(2000),
    "publishedOn" DATE NOT NULL,
    "storageKey" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignJournal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CampaignJournal_storageKey_key" ON "CampaignJournal"("storageKey");
CREATE INDEX "CampaignJournal_campaignId_publishedOn_idx" ON "CampaignJournal"("campaignId", "publishedOn");
CREATE INDEX "CampaignJournal_publishedOn_idx" ON "CampaignJournal"("publishedOn");

ALTER TABLE "CampaignJournal" ADD CONSTRAINT "CampaignJournal_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
