CREATE TABLE "NewsAiAttempt" (
    "id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" TEXT NOT NULL DEFAULT 'pending',
    "httpStatus" INTEGER,
    "protocol" TEXT NOT NULL,
    "requestedModel" TEXT NOT NULL,
    "reportedModel" TEXT,
    "imageModel" TEXT,
    "targetKind" TEXT,
    "targetId" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "totalTokens" INTEGER,
    "estimatedUsd" DECIMAL(20,10),
    "pricing" TEXT NOT NULL DEFAULT 'unknown',
    CONSTRAINT "NewsAiAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NewsAiWork" (
    "operationId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetKind" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NewsAiWork_pkey" PRIMARY KEY ("operationId")
);

CREATE INDEX "NewsAiAttempt_mode_startedAt_id_idx" ON "NewsAiAttempt"("mode", "startedAt", "id");
CREATE INDEX "NewsAiWork_mode_completedAt_idx" ON "NewsAiWork"("mode", "completedAt");
