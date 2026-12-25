ALTER TABLE "Article" DROP CONSTRAINT "Article_id_fkey";
ALTER TABLE "Article" ADD COLUMN "auto" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "imageUrl" TEXT,
  ADD COLUMN "sources" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "reportIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- One-time fresh start, approved for phase 0: all collected news, trends, drafts and published items.
TRUNCATE TABLE "Report", "Event", "Trend", "Draft", "Article" CASCADE;
-- Forget feed cache markers so every feed is fetched again.
UPDATE "Endpoint" SET "etag" = NULL, "modified" = NULL;
