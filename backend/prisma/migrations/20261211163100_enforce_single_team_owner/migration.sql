BEGIN;

-- Team creation inserts the team and its founder in the same transaction.
-- PostgreSQL uses the same CURRENT_TIMESTAMP for both defaults.
WITH founders AS (
    SELECT member."teamId", member."userId",
           COUNT(*) OVER (PARTITION BY member."teamId") AS candidates
    FROM "TeamMember" AS member
    JOIN "Team" AS team ON team."id" = member."teamId"
    WHERE member."joinedAt" = team."createdAt"
)
UPDATE "TeamMember" AS member
SET "role" = CASE
    WHEN EXISTS (
        SELECT 1 FROM founders
        WHERE founders.candidates = 1
          AND founders."teamId" = member."teamId"
          AND founders."userId" = member."userId"
    ) THEN 'OWNER'::"TeamRole"
    ELSE 'ADMIN'::"TeamRole"
END
WHERE member."role" = 'OWNER' OR EXISTS (
    SELECT 1 FROM founders
    WHERE founders.candidates = 1
      AND founders."teamId" = member."teamId"
      AND founders."userId" = member."userId"
);

CREATE UNIQUE INDEX "TeamMember_single_owner"
ON "TeamMember" ("teamId") WHERE "role" = 'OWNER';

COMMIT;
