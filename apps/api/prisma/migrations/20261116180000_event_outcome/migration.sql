-- Conclusion d'un event.
CREATE TYPE "EventOutcome" AS ENUM ('major_victory', 'minor_victory', 'draw', 'minor_defeat', 'major_defeat');
ALTER TABLE "Event" ADD COLUMN "outcome" "EventOutcome";
