-- Camp Toccoa : avancée du cycle de formation et aptitudes évaluées chez les Pvt.
CREATE TYPE "TrainingStage" AS ENUM ('starting', 'combattant', 'ms_kit', 'ms_cqb', 'ms_reperage', 'ms_attaque_defense', 'bleusaille');
CREATE TYPE "AptitudeStatus" AS ENUM ('in_progress', 'acquired');

CREATE TABLE "TrainingCycle" (
    "id" TEXT NOT NULL DEFAULT 'current',
    "stage" "TrainingStage" NOT NULL DEFAULT 'starting',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TrainingCycle_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Aptitude" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Aptitude_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Aptitude_name_key" ON "Aptitude"("name");
CREATE INDEX "Aptitude_position_idx" ON "Aptitude"("position");

CREATE TABLE "AptitudeEvaluation" (
    "userId" TEXT NOT NULL,
    "aptitudeId" TEXT NOT NULL,
    "status" "AptitudeStatus" NOT NULL DEFAULT 'in_progress',
    "evaluatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AptitudeEvaluation_pkey" PRIMARY KEY ("userId", "aptitudeId")
);
CREATE INDEX "AptitudeEvaluation_aptitudeId_idx" ON "AptitudeEvaluation"("aptitudeId");
CREATE INDEX "AptitudeEvaluation_evaluatedById_idx" ON "AptitudeEvaluation"("evaluatedById");
ALTER TABLE "AptitudeEvaluation" ADD CONSTRAINT "AptitudeEvaluation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AptitudeEvaluation" ADD CONSTRAINT "AptitudeEvaluation_aptitudeId_fkey" FOREIGN KEY ("aptitudeId") REFERENCES "Aptitude"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AptitudeEvaluation" ADD CONSTRAINT "AptitudeEvaluation_evaluatedById_fkey" FOREIGN KEY ("evaluatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Cycle « En commencement » et aptitudes par défaut (modifiables ensuite par le Staff Toccoa).
INSERT INTO "TrainingCycle" ("id", "stage", "updatedAt") VALUES ('current', 'starting', CURRENT_TIMESTAMP);
INSERT INTO "Aptitude" ("id", "name", "position") VALUES
    ('apt_tir', 'Aptitude au tir', 0),
    ('apt_grenade', 'Aptitude au lancer de grenade', 1),
    ('apt_communication', 'Aptitude à la communication', 2),
    ('apt_equipe', 'Aptitude au travail en équipe', 3),
    ('apt_ordres', 'Aptitude à suivre des ordres', 4),
    ('apt_coordonnees', 'Aptitude à travailler avec des coordonnées', 5),
    ('apt_discretion', 'Aptitude à la discrétion', 6),
    ('apt_urbain', 'Aptitude à évoluer en environnement urbain', 7),
    ('apt_improvisation', 'Aptitude à improviser en situation d''urgence', 8);
