-- Fiches de membres non inscrits (créées depuis Discord, jamais connectés).
ALTER TABLE "User" ADD COLUMN "unclaimed" BOOLEAN NOT NULL DEFAULT false;
