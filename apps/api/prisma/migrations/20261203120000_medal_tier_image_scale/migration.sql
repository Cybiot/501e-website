-- Échelle d'affichage propre à chaque palier (bronze, argent, or), initialisée avec l'échelle actuelle.
ALTER TABLE "Medal" ADD COLUMN "imageScaleBronze" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "Medal" ADD COLUMN "imageScaleSilver" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "Medal" ADD COLUMN "imageScaleGold" INTEGER NOT NULL DEFAULT 100;
UPDATE "Medal" SET "imageScaleBronze" = "imageScale", "imageScaleSilver" = "imageScale", "imageScaleGold" = "imageScale";
