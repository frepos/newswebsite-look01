CREATE TABLE "SourcePhoto" (
  "hash" TEXT PRIMARY KEY,
  "mime" TEXT NOT NULL,
  "data" BYTEA NOT NULL
);
CREATE TABLE "SourceCapture" (
  "reportId" TEXT PRIMARY KEY REFERENCES "Report"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "dueAt" TIMESTAMP(3),
  "lease" TEXT,
  "capturedAt" TIMESTAMP(3),
  "fingerprint" TEXT,
  "metadata" JSONB,
  "html" BYTEA,
  "archiveDay" TEXT,
  "archiveSelected" BOOLEAN NOT NULL DEFAULT false,
  "editorSelected" BOOLEAN NOT NULL DEFAULT false,
  "publishedSource" BOOLEAN NOT NULL DEFAULT false,
  "photoHash" TEXT REFERENCES "SourcePhoto"("hash") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "SourceCapture_dueAt_idx" ON "SourceCapture"("dueAt");
CREATE INDEX "SourceCapture_archiveDay_idx" ON "SourceCapture"("archiveDay");
CREATE TABLE "SourceCaptureVersion" (
  "id" TEXT PRIMARY KEY,
  "reportId" TEXT NOT NULL REFERENCES "SourceCapture"("reportId") ON DELETE CASCADE ON UPDATE CASCADE,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL
);
CREATE INDEX "SourceCaptureVersion_reportId_capturedAt_idx" ON "SourceCaptureVersion"("reportId", "capturedAt");
ALTER TABLE "SiteSetting"
  ADD COLUMN "archiveIran" INTEGER NOT NULL DEFAULT 40,
  ADD COLUMN "archiveWorld" INTEGER NOT NULL DEFAULT 25,
  ADD COLUMN "reviewSample" INTEGER NOT NULL DEFAULT 10;

INSERT INTO "SourceCapture" ("reportId", "archiveDay", "dueAt")
SELECT r.id, to_char(r."observedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD'), CURRENT_TIMESTAMP
FROM "Report" r JOIN "Source" s ON s.id = r."sourceId"
WHERE r.mode = 'live' AND r.via IN ('RSS', 'Publisher site')
  AND s.kind IN ('LOCAL', 'INTERNATIONAL') AND s.enabled
  AND r."observedAt" >= CURRENT_TIMESTAMP - INTERVAL '24 hours'
ON CONFLICT ("reportId") DO NOTHING;
