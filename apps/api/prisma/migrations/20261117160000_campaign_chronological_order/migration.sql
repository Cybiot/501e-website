-- L'ordre des events d'une campagne n'est plus manuel : il suit la date de l'event,
-- puis la date de création pour départager deux events à la même date.
UPDATE "Event" AS e
SET "campaignPosition" = ordered.position
FROM (
    SELECT "id",
           ROW_NUMBER() OVER (
               PARTITION BY "campaignId"
               ORDER BY "startsAt" ASC, "createdAt" ASC, "id" ASC
           ) AS position
    FROM "Event"
    WHERE "campaignId" IS NOT NULL
) AS ordered
WHERE e."id" = ordered."id";
