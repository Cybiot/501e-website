-- Police militaire : documents d'organisation des pôles et dossiers militaires.
CREATE TYPE "MilitaryRecordKind" AS ENUM ('commendation', 'note', 'warning', 'sanction');

CREATE TABLE "PoleDocument" (
    "id" TEXT NOT NULL,
    "pole" VARCHAR(40) NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(300),
    "url" VARCHAR(500) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PoleDocument_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PoleDocument_pole_position_idx" ON "PoleDocument"("pole", "position");

CREATE TABLE "MilitaryRecordEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "MilitaryRecordKind" NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" VARCHAR(4000),
    "url" VARCHAR(500),
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MilitaryRecordEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MilitaryRecordEntry_userId_occurredAt_idx" ON "MilitaryRecordEntry"("userId", "occurredAt");
CREATE INDEX "MilitaryRecordEntry_authorId_idx" ON "MilitaryRecordEntry"("authorId");
ALTER TABLE "MilitaryRecordEntry" ADD CONSTRAINT "MilitaryRecordEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MilitaryRecordEntry" ADD CONSTRAINT "MilitaryRecordEntry_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
