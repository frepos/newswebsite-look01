-- "Look" is now called "skin". The stored choice is kept.
ALTER TABLE "SiteSetting" RENAME COLUMN "look" TO "skin";
UPDATE "SiteSetting" SET "skin" = CASE "skin" WHEN 'look-00' THEN 'skin00' ELSE 'skin01' END;
