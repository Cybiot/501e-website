-- Nouveaux noms des grades de technicien (l'abréviation T/5., T/4., T/3. ne change pas).
UPDATE "Rank" SET "name" = 'Corporal Tech' WHERE "abbreviation" = 'T/5.';
UPDATE "Rank" SET "name" = 'Sergeant Tech' WHERE "abbreviation" = 'T/4.';
UPDATE "Rank" SET "name" = 'Staff Sergeant Tech' WHERE "abbreviation" = 'T/3.';
