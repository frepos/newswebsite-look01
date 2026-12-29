ALTER TABLE "SiteSetting"
  ADD COLUMN "font" TEXT NOT NULL DEFAULT 'font-default',
  ADD COLUMN "aiPreset" TEXT NOT NULL DEFAULT 'auto-attributed';
