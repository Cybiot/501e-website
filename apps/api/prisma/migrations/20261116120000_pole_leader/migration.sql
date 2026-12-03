-- Chef de pôle : membre choisi dans les paramètres pour chaque pôle.
ALTER TABLE "Responsibility" ADD COLUMN "leaderId" TEXT;
CREATE INDEX "Responsibility_leaderId_idx" ON "Responsibility"("leaderId");
ALTER TABLE "Responsibility" ADD CONSTRAINT "Responsibility_leaderId_fkey" FOREIGN KEY ("leaderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
