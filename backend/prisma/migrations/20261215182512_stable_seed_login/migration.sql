ALTER TABLE "User" ADD COLUMN "seedLogin" TEXT;

-- The old seed hashed once for all five accounts. Require that shared salted
-- hash so a player who reused a demo login cannot inherit password resets.
WITH demos(login) AS (
    VALUES ('hasaliho'), ('vpoka'), ('johuber'), ('kmashkoo'), ('kmautner')
)
UPDATE "User" AS u
SET "seedLogin" = demos.login
FROM demos
WHERE u.email = demos.login || '@pointblank.local'
  AND EXISTS (
      SELECT 1 FROM "User" AS other
      WHERE other.id <> u.id AND other."passwordHash" = u."passwordHash"
  );

CREATE UNIQUE INDEX "User_seedLogin_key" ON "User"("seedLogin");
