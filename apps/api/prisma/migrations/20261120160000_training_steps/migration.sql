-- Cycle de formation : les entraînements deviennent une liste modifiable par le Staff Toccoa
-- (ajout, suppression, ordre, textes côté Pvt et côté Staff). Le cycle pointe vers l'entraînement en cours ;
-- sans entraînement en cours, il est « En commencement ».
CREATE TABLE "TrainingStep" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "recruitText" VARCHAR(1000) NOT NULL DEFAULT '',
    "recruitPoints" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "staffText" VARCHAR(4000) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TrainingStep_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TrainingStep_name_key" ON "TrainingStep"("name");
CREATE INDEX "TrainingStep_position_idx" ON "TrainingStep"("position");

INSERT INTO "TrainingStep" ("id", "name", "position", "recruitText", "recruitPoints", "staffText", "updatedAt") VALUES
    ('step_combattant', 'Entraînement du combattant', 0, 'Ton baptême du feu au camp. Peu importe ton niveau en arrivant : ici, on apprend à se battre ensemble, en pleine immersion RP. Tu en ressortiras avec une escouade sur qui compter.', ARRAY['Lancers de grenades, séance de tir et parcours du combattant', 'Les bons réflexes sous le feu : bouger, se couvrir, ne jamais rester planté', 'Une vraie attaque (ou défense) pour mettre tout ça en pratique']::TEXT[], 'Premier entraînement du cycle de formation. Il consiste en 2 phases :
• Une longue phase théorique qui comprend un entraînement aux grenades, un exercice de tir et un parcours du combattant. Il faut également habituer les recrues à ne pas rester statiques lors d''une attaque ennemie.
• Une phase d''attaque ou de défense pour mettre en œuvre ce qui a été vu sur la première phase.
L''entraînement du combattant doit être très basé sur le RP et doit appuyer énormément sur la cohésion. Peu importe le niveau des recrues, le but est qu''elles travaillent ensemble.', CURRENT_TIMESTAMP),
    ('step_ms_kit', 'MS Kit', 1, 'Médecin, mitrailleur, sapeur, chef de groupe… Atelier après atelier, tu essaies tous les rôles de la compagnie. C''est le moment de découvrir celui qui te correspond.', ARRAY['Grenadier, Medic, AT et Combat Engineer', 'Mortier, MG, et peut-être même Sniper', 'SL, Radioman et Commandant : prendre la tête du groupe']::TEXT[], 'La Mise en Situation Kit est constituée de plusieurs ateliers. Chaque atelier permet de voir un ou plusieurs kits avec leurs spécificités. Ateliers dans l''ordre :
• Atelier Grenadier
• Atelier Medic
• Atelier AT
• Atelier Combat Engineer
• Atelier Mortier
• Atelier MG
• (Atelier Sniper)
• Atelier SL/Radioman/Commandant', CURRENT_TIMESTAMP),
    ('step_ms_cqb', 'MS CQB', 2, 'Rues étroites, portes à enfoncer, ennemis à chaque étage : bienvenue dans le combat rapproché. Une mise en situation intense où la coordination fait toute la différence.', ARRAY['Entrer dans un bâtiment et le nettoyer pièce par pièce', 'Le groupe support couvre, le groupe assaut prend d''assaut', 'Grenades en intérieur : la bonne pièce, au bon moment', 'Penser en 3D : toits, étages et angles morts']::TEXT[], 'La MS CQB fait travailler le combat rapproché. Il faut qu''il y ait des parties en ville et dans les bâtiments.
Partie théorique :
• montrer comment entrer dans un bâtiment
• introduire la notion du groupe support qui suppress pendant que le groupe assaut prend le bâtiment
• un exercice de lancer de grenades dans un bâtiment
Ensuite, 2 à 3 points à prendre ou à défendre qui font travailler le combat en ville ou rapproché et la 3D (faire attention aux toits/étages des bâtiments et travailler les ouvertures d''angle).', CURRENT_TIMESTAMP),
    ('step_ms_reperage', 'MS Repérage/Infiltration', 3, 'Ici, ce ne sont pas tes balles mais tes yeux qui feront gagner la bataille. Jumelles en main et carte dépliée, deviens celui qui voit l''ennemi avant qu''il ne te voie, puis glisse-toi derrière ses lignes.', ARRAY['Identifier d''un coup d''œil véhicules, tentes, munitions et radios', 'Repérer aux jumelles et transmettre azimuts, coordonnées et distances', 'Infiltration et sabotage en territoire ennemi']::TEXT[], 'Cette MS fait travailler d''autres compétences que le combat. Le but est de savoir utiliser sa carte, transmettre des coordonnées essentielles au commandant et faire un peu d''infiltration et de sabotage.
Partie théorique avec 2 ateliers :
• Un atelier qui montre une grande variété de véhicules/tentes/munitions/radios… pour permettre aux Pvt de savoir ce qu''ils ont devant les yeux
• Un atelier où les Pvt doivent repérer de nombreux éléments autour d''eux avec des jumelles et communiquer les azimuts/coordonnées/distances
Ensuite, 2 à 3 points qui font travailler le repérage, l''infiltration et le sabotage.', CURRENT_TIMESTAMP),
    ('step_ms_attaque_defense', 'MS Attaque/Défense', 4, 'Le grand test de la stratégie. Construire un plan, tenir une position, s''adapter quand rien ne se passe comme prévu : c''est la dernière marche avant la Bleusaille, et la plus exigeante.', ARRAY['Creuser et fortifier ses propres défenses', 'Attaquer en coordonnant groupe support et groupe assaut', 'Prendre des positions fortifiées ou non, tenir une position sous pression']::TEXT[], 'La MS Attaque/Défense est la plus simple en théorie mais la plus compliquée en pratique. Le but est de travailler la stratégie, l''établissement de plans d''attaque ou de défense et la réaction en situation imprévue.
Phase théorique :
• Préparation de défenses avec des constructions en terre
• Exercice d''attaque avec groupe Support et groupe Assaut
Ensuite, 2 à 3 points à attaquer ou défendre (dans n''importe quel ordre) :
• Une attaque sur position non fortifiée
• Une attaque de position fortifiée
• Une défense de position à renforcer
C''est la dernière MS avant la Bleusaille : les points doivent être équilibrés pour que les OPFOR n''aient pas trop besoin de restreindre leurs tirs (surtout sur le dernier point).', CURRENT_TIMESTAMP),
    ('step_bleusaille', 'Bleusaille', 5, 'Le grand jour. Tout commence par un saut en parachute au-dessus des lignes ennemies, puis c''est à toi et à ta promotion de prouver tout ce que vous avez appris. Réussis-la, et tu quitteras le camp Toccoa la tête haute.', ARRAY['Parachutage', 'Infiltration et repérage', 'Combat rapproché', 'Attaque et défense']::TEXT[], 'La Bleusaille est l''évaluation finale des recrues. Elle reprend l''ensemble des connaissances acquises lors des différentes MS.
Il est impératif que la Bleusaille commence par un parachutage. Ensuite, 2 à 3 points qui doivent reprendre (dans n''importe quel ordre) :
• Infiltration/Repérage
• CQB
• Attaque/Défense
Pendant la Bleusaille, les recrues sont laissées au maximum à elles-mêmes mais peuvent compter sur l''aide d''alliés Staff en cas de besoin.', CURRENT_TIMESTAMP);

ALTER TABLE "TrainingCycle" ADD COLUMN "currentStepId" TEXT;
UPDATE "TrainingCycle" SET "currentStepId" = 'step_' || "stage"::TEXT WHERE "stage" <> 'starting';
ALTER TABLE "TrainingCycle" DROP COLUMN "stage";
DROP TYPE "TrainingStage";
CREATE INDEX "TrainingCycle_currentStepId_idx" ON "TrainingCycle"("currentStepId");
ALTER TABLE "TrainingCycle" ADD CONSTRAINT "TrainingCycle_currentStepId_fkey" FOREIGN KEY ("currentStepId") REFERENCES "TrainingStep"("id") ON DELETE SET NULL ON UPDATE CASCADE;
