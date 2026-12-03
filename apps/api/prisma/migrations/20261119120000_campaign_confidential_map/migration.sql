-- Carte des opérations confidentielle des campagnes (membres de la 501e uniquement).
ALTER TABLE "Campaign" ADD COLUMN "confidentialMapId" TEXT;
CREATE INDEX "Campaign_confidentialMapId_idx" ON "Campaign"("confidentialMapId");
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_confidentialMapId_fkey" FOREIGN KEY ("confidentialMapId") REFERENCES "EventImage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
