-- Pôle Recrutement : inscription des personnes recrutées (nom RP, heures de jeu, identifiant Discord, âge).
CREATE TABLE "RecruitRegistration" (
    "id" TEXT NOT NULL,
    "rpName" VARCHAR(60) NOT NULL,
    "playHours" INTEGER NOT NULL,
    "discordId" VARCHAR(40) NOT NULL,
    "age" INTEGER NOT NULL,
    "recruitedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RecruitRegistration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RecruitRegistration_discordId_key" ON "RecruitRegistration"("discordId");
CREATE INDEX "RecruitRegistration_createdAt_idx" ON "RecruitRegistration"("createdAt");
CREATE INDEX "RecruitRegistration_recruitedById_idx" ON "RecruitRegistration"("recruitedById");
ALTER TABLE "RecruitRegistration" ADD CONSTRAINT "RecruitRegistration_recruitedById_fkey" FOREIGN KEY ("recruitedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
