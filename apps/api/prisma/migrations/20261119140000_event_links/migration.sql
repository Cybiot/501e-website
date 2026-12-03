-- Events : plusieurs vidéos du point de vue de l'admin et plusieurs documents (au lieu d'un seul de chaque).
CREATE TYPE "EventLinkKind" AS ENUM ('video', 'document');

CREATE TABLE "EventLink" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "kind" "EventLinkKind" NOT NULL,
    "title" VARCHAR(120),
    "url" VARCHAR(500) NOT NULL,
    "membersOnly" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "EventLink_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EventLink_eventId_position_idx" ON "EventLink"("eventId", "position");
ALTER TABLE "EventLink" ADD CONSTRAINT "EventLink_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Reprise des liens existants.
INSERT INTO "EventLink" ("id", "eventId", "kind", "url", "membersOnly", "position")
SELECT gen_random_uuid()::text, "id", 'video', "videoUrl", false, 0
FROM "Event" WHERE "videoUrl" IS NOT NULL AND "videoUrl" <> '';

INSERT INTO "EventLink" ("id", "eventId", "kind", "title", "url", "membersOnly", "position")
SELECT gen_random_uuid()::text, "id", 'document', COALESCE(NULLIF("documentTitle", ''), 'Document'), "documentUrl", "documentMembersOnly", 0
FROM "Event" WHERE "documentUrl" IS NOT NULL AND "documentUrl" <> '';

ALTER TABLE "Event" DROP COLUMN "videoUrl",
DROP COLUMN "documentTitle",
DROP COLUMN "documentUrl",
DROP COLUMN "documentMembersOnly";
