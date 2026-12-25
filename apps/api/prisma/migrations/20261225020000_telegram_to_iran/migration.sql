-- Telegram channels are local coverage: move their published stories to the Iran section.
UPDATE "Article" SET "category" = 'iran'
WHERE "auto" AND "category" = 'world' AND "sources"::text LIKE '%https://t.me/%';
