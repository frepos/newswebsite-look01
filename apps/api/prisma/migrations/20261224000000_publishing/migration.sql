CREATE TABLE "Article" (
  "id" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "headline" TEXT NOT NULL,
  "lead" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "image" BYTEA,
  "alt" TEXT NOT NULL DEFAULT '',
  "caption" TEXT NOT NULL DEFAULT '',
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Article_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Article_mode_category_publishedAt_idx" ON "Article"("mode", "category", "publishedAt");
ALTER TABLE "Article" ADD CONSTRAINT "Article_id_fkey" FOREIGN KEY ("id") REFERENCES "Draft"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "SiteSetting" (
  "id" TEXT NOT NULL,
  "look" TEXT NOT NULL,
  CONSTRAINT "SiteSetting_pkey" PRIMARY KEY ("id")
);
