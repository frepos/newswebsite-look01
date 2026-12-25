-- Already published stories: move the credit from the lead to the start of the body,
-- and drop the second attribution that followed it.
UPDATE "Article" SET
  "body" = substring("lead" from '^به نقل از [^،]+،') || ' ' || "body",
  "lead" = regexp_replace("lead", '^به نقل از [^،]+، *((به گزارش|به نقل از) [^،]+، *)?', '')
WHERE "auto" AND "lead" LIKE 'به نقل از %،%';
