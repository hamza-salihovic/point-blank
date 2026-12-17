ALTER TABLE "User"
  ALTER COLUMN "passwordHash" DROP NOT NULL,
  ADD COLUMN "fortyTwoId" TEXT,
  ADD CONSTRAINT "User_has_login" CHECK ("passwordHash" IS NOT NULL OR "fortyTwoId" IS NOT NULL);

CREATE UNIQUE INDEX "User_fortyTwoId_key" ON "User"("fortyTwoId");
