/*
  Warnings:

  - You are about to drop the column `gamesLost` on the `Stats` table. All the data in the column will be lost.
  - You are about to drop the column `gamesWon` on the `Stats` table. All the data in the column will be lost.
  - You are about to drop the column `playtime` on the `Stats` table. All the data in the column will be lost.
  - You are about to drop the column `shotsFired` on the `Stats` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Stats" DROP COLUMN "gamesLost",
DROP COLUMN "gamesWon",
DROP COLUMN "playtime",
DROP COLUMN "shotsFired",
ADD COLUMN     "mp_gamesLost" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "mp_gamesWon" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "mp_playtime" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "mp_shotsFired" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sp_gamesLost" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sp_gamesWon" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sp_playtime" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sp_shotsFired" INTEGER NOT NULL DEFAULT 0;
