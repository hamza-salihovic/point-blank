-- AlterTable
ALTER TABLE "ChatMessage" ADD COLUMN     "readAt" TIMESTAMP(3),
ADD COLUMN     "system" JSONB;
