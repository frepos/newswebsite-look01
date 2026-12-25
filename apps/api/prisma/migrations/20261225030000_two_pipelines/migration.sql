-- International reports no longer need to mention Iran to appear in the news wire.
ALTER TABLE "Report" DROP COLUMN "wireEligible";
ALTER TABLE "Report" ADD COLUMN "wireEligible" BOOLEAN GENERATED ALWAYS AS (true) STORED;
UPDATE "Endpoint" SET "etag" = NULL, "modified" = NULL;

-- The source alone decides the section of already published stories.
UPDATE "Article" SET "category" = CASE WHEN EXISTS (
  SELECT 1 FROM jsonb_array_elements("sources") AS s
  WHERE s->>'name' IN ('بلومبرگ', 'اکونومیست', 'سی‌ان‌بی‌سی', 'رویترز')
) THEN 'world' ELSE 'iran' END
WHERE "auto";
