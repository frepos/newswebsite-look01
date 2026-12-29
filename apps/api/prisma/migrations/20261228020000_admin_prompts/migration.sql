CREATE TABLE "PromptOverride" (
    "id" TEXT NOT NULL,
    "sections" JSONB NOT NULL,
    "version" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PromptOverride_pkey" PRIMARY KEY ("id")
);
