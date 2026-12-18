/*
  Warnings:

  - The values [PENDING] on the enum `MatchStatus` will be removed. If these variants are still used in the database, this will fail.
  - The primary key for the `Friendship` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - You are about to drop the column `addresseeId` on the `Friendship` table. All the data in the column will be lost.
  - You are about to drop the column `createdAt` on the `Friendship` table. All the data in the column will be lost.
  - You are about to drop the column `id` on the `Friendship` table. All the data in the column will be lost.
  - You are about to drop the column `updatedAt` on the `Friendship` table. All the data in the column will be lost.
  - You are about to drop the column `createdAt` on the `Match` table. All the data in the column will be lost.
  - You are about to drop the column `createdAt` on the `User` table. All the data in the column will be lost.
  - You are about to drop the column `losses` on the `User` table. All the data in the column will be lost.
  - You are about to drop the column `updatedAt` on the `User` table. All the data in the column will be lost.
  - You are about to drop the column `wins` on the `User` table. All the data in the column will be lost.
  - You are about to drop the `RoundLog` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[requesterId,targetId]` on the table `Friendship` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `targetId` to the `Friendship` table without a default value. This is not possible if the table is not empty.
  - Added the required column `updated` to the `Friendship` table without a default value. This is not possible if the table is not empty.
  - Added the required column `seed` to the `Match` table without a default value. This is not possible if the table is not empty.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "MatchStatus_new" AS ENUM ('STARTING', 'IN_PROGRESS', 'FINISHED', 'ABORTED');
ALTER TABLE "public"."Match" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Match" ALTER COLUMN "status" TYPE "MatchStatus_new" USING ("status"::text::"MatchStatus_new");
ALTER TYPE "MatchStatus" RENAME TO "MatchStatus_old";
ALTER TYPE "MatchStatus_new" RENAME TO "MatchStatus";
DROP TYPE "public"."MatchStatus_old";
ALTER TABLE "Match" ALTER COLUMN "status" SET DEFAULT 'STARTING';
COMMIT;

-- DropForeignKey
ALTER TABLE "Friendship" DROP CONSTRAINT "Friendship_addresseeId_fkey";

-- DropForeignKey
ALTER TABLE "RoundLog" DROP CONSTRAINT "RoundLog_matchId_fkey";

-- DropForeignKey
ALTER TABLE "RoundLog" DROP CONSTRAINT "RoundLog_shooterId_fkey";

-- DropForeignKey
ALTER TABLE "RoundLog" DROP CONSTRAINT "RoundLog_targetId_fkey";

-- DropIndex
DROP INDEX "Friendship_requesterId_addresseeId_key";

-- AlterTable
ALTER TABLE "Friendship" DROP CONSTRAINT "Friendship_pkey",
DROP COLUMN "addresseeId",
DROP COLUMN "createdAt",
DROP COLUMN "id",
DROP COLUMN "updatedAt",
ADD COLUMN     "created" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "targetId" TEXT NOT NULL,
ADD COLUMN     "updated" TIMESTAMP(3) NOT NULL;

-- AlterTable
ALTER TABLE "Match" DROP COLUMN "createdAt",
ADD COLUMN     "isBotMatch" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "seed" INTEGER NOT NULL,
ADD COLUMN     "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "status" SET DEFAULT 'STARTING';

-- AlterTable
ALTER TABLE "User" RENAME COLUMN "createdAt" TO "created";
ALTER TABLE "User" RENAME COLUMN "updatedAt" TO "updated";
ALTER TABLE "User" DROP COLUMN "losses",
DROP COLUMN "wins",
ADD COLUMN     "lastOnline" TIMESTAMP(3);
ALTER TABLE "User" ALTER COLUMN "updated" SET DEFAULT CURRENT_TIMESTAMP;

-- DropTable
DROP TABLE "RoundLog";

-- DropEnum
DROP TYPE "ShellType";

-- CreateTable
CREATE TABLE "Stats" (
    "userId" TEXT NOT NULL,
    "gamesWon" INTEGER NOT NULL DEFAULT 0,
    "gamesLost" INTEGER NOT NULL DEFAULT 0,
    "shotsFired" INTEGER NOT NULL DEFAULT 0,
    "playtime" INTEGER NOT NULL DEFAULT 0
);

-- CreateIndex
CREATE UNIQUE INDEX "Stats_userId_key" ON "Stats"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Friendship_requesterId_targetId_key" ON "Friendship"("requesterId", "targetId");

-- AddForeignKey
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Stats" ADD CONSTRAINT "Stats_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
