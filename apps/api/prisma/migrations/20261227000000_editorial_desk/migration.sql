BEGIN;
-- AlterTable
ALTER TABLE "Article" ADD COLUMN     "format" TEXT NOT NULL DEFAULT 'article',
ADD COLUMN     "owned" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "promoted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "revisedAt" TIMESTAMP(3),
ADD COLUMN     "visible" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "EditorialJob" (
    "id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "format" TEXT NOT NULL,
    "reportIds" TEXT[],
    "fingerprint" TEXT NOT NULL,
    "articleId" TEXT,
    "state" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "lease" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EditorialJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EditorialLog" (
    "id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "snapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EditorialLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EditorialControl" (
    "id" TEXT NOT NULL,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "blockedUntil" TIMESTAMP(3),
    "problem" TEXT,
    "checkedAt" TIMESTAMP(3),

    CONSTRAINT "EditorialControl_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EditorialJob_articleId_key" ON "EditorialJob"("articleId");

-- CreateIndex
CREATE INDEX "EditorialJob_mode_category_state_dueAt_idx" ON "EditorialJob"("mode", "category", "state", "dueAt");

-- CreateIndex
CREATE INDEX "EditorialJob_mode_updatedAt_idx" ON "EditorialJob"("mode", "updatedAt");

-- CreateIndex
CREATE INDEX "EditorialLog_mode_category_action_createdAt_idx" ON "EditorialLog"("mode", "category", "action", "createdAt");

-- CreateIndex
CREATE INDEX "EditorialLog_jobId_createdAt_idx" ON "EditorialLog"("jobId", "createdAt");

-- Keep every existing public ID. A report overlap also covers regrouped events.
UPDATE "Article" SET "owned" = true WHERE NOT "auto";
INSERT INTO "EditorialJob" ("id","mode","category","headline","score","format","reportIds","fingerprint","articleId","state","reason","dueAt","updatedAt")
SELECT 'article-' || a.id, a.mode, a.category, a.headline, 0, 'article',
       CASE WHEN a."auto" THEN a."reportIds" ELSE COALESCE(d."sourceIds",a."reportIds") END,
       'legacy', a.id, CASE WHEN a."auto" THEN 'published' ELSE 'owned' END,
       'انتشار پیشین', a."publishedAt", a."updatedAt"
FROM "Article" a LEFT JOIN "Draft" d ON d.id = a.id;
INSERT INTO "EditorialLog" ("id","mode","category","jobId","action","createdAt")
SELECT 'initial-' || id, mode, category, 'article-' || id, 'published', "publishedAt"
FROM "Article" WHERE "auto";
COMMIT;
