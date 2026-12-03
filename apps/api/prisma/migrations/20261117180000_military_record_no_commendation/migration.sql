-- Les félicitations disparaissent du dossier militaire : les entrées existantes deviennent des notes.
UPDATE "MilitaryRecordEntry" SET "kind" = 'note' WHERE "kind" = 'commendation';

ALTER TYPE "MilitaryRecordKind" RENAME TO "MilitaryRecordKind_old";
CREATE TYPE "MilitaryRecordKind" AS ENUM ('note', 'warning', 'sanction');
ALTER TABLE "MilitaryRecordEntry"
    ALTER COLUMN "kind" TYPE "MilitaryRecordKind" USING ("kind"::text::"MilitaryRecordKind");
DROP TYPE "MilitaryRecordKind_old";
