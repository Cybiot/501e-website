-- Images des events et campagnes : clés étrangères vers la bibliothèque (au lieu des clés de stockage).
-- ON DELETE RESTRICT : la base refuse de supprimer une image encore utilisée, même en cas d'accès concurrent.

-- Toute clé encore absente de la bibliothèque y est d'abord versée.
INSERT INTO "EventImage" ("id", "storageKey", "name")
SELECT gen_random_uuid()::text, k, 'Image importée'
FROM (
    SELECT "imageKey" AS k FROM "Event"
    UNION SELECT "scoreboardKey" FROM "Event"
    UNION SELECT "imageKey" FROM "Campaign"
    UNION SELECT "mapKey" FROM "Campaign"
) AS keys
WHERE k IS NOT NULL
ON CONFLICT ("storageKey") DO NOTHING;

ALTER TABLE "Event" ADD COLUMN "imageId" TEXT, ADD COLUMN "scoreboardId" TEXT;
ALTER TABLE "Campaign" ADD COLUMN "imageId" TEXT, ADD COLUMN "mapId" TEXT;

UPDATE "Event" e SET "imageId" = i."id" FROM "EventImage" i WHERE i."storageKey" = e."imageKey";
UPDATE "Event" e SET "scoreboardId" = i."id" FROM "EventImage" i WHERE i."storageKey" = e."scoreboardKey";
UPDATE "Campaign" c SET "imageId" = i."id" FROM "EventImage" i WHERE i."storageKey" = c."imageKey";
UPDATE "Campaign" c SET "mapId" = i."id" FROM "EventImage" i WHERE i."storageKey" = c."mapKey";

ALTER TABLE "Event" DROP COLUMN "imageKey", DROP COLUMN "scoreboardKey";
ALTER TABLE "Campaign" DROP COLUMN "imageKey", DROP COLUMN "mapKey";

CREATE INDEX "Event_imageId_idx" ON "Event"("imageId");
CREATE INDEX "Event_scoreboardId_idx" ON "Event"("scoreboardId");
CREATE INDEX "Campaign_imageId_idx" ON "Campaign"("imageId");
CREATE INDEX "Campaign_mapId_idx" ON "Campaign"("mapId");

ALTER TABLE "Event" ADD CONSTRAINT "Event_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "EventImage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Event" ADD CONSTRAINT "Event_scoreboardId_fkey" FOREIGN KEY ("scoreboardId") REFERENCES "EventImage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "EventImage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_mapId_fkey" FOREIGN KEY ("mapId") REFERENCES "EventImage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
