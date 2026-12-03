-- Une campagne n'a pas de dates : elle est en cours ou terminée.
CREATE TYPE "CampaignStatus" AS ENUM ('ongoing', 'finished');
ALTER TABLE "Campaign" ADD COLUMN "status" "CampaignStatus" NOT NULL DEFAULT 'ongoing';
