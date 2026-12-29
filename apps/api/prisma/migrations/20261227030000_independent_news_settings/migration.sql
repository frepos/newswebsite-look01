ALTER TABLE "SiteSetting"
  ADD COLUMN "automatic" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "openingCredit" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "articleFormat" TEXT NOT NULL DEFAULT 'evidence',
  ADD COLUMN "sourceImage" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "generatedImage" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "writingModel" TEXT NOT NULL DEFAULT 'gpt-6.2-sol',
  ADD COLUMN "translationModel" TEXT NOT NULL DEFAULT 'gpt-6.2-sol';

UPDATE "SiteSetting"
SET "automatic" = false,
    "openingCredit" = false,
    "articleFormat" = CASE "aiPreset"
      WHEN 'editor-quick' THEN 'quick'
      WHEN 'editor-standard' THEN 'standard'
      ELSE 'detailed'
    END,
    "generatedImage" = "aiPreset" = 'editor-detailed-image'
WHERE "aiPreset" IN ('editor-quick', 'editor-standard', 'editor-detailed', 'editor-detailed-image');
