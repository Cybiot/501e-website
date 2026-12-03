-- Bibliothèque d'images des events et campagnes.
CREATE TABLE "EventImage" (
    "id" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EventImage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EventImage_storageKey_key" ON "EventImage"("storageKey");
CREATE INDEX "EventImage_createdAt_idx" ON "EventImage"("createdAt");
ALTER TABLE "EventImage" ADD CONSTRAINT "EventImage_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Images déjà utilisées : versées dans la bibliothèque.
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
