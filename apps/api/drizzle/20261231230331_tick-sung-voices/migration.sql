INSERT INTO "voice_capability" ("user_id", "voice")
SELECT DISTINCT dm."user_id", dm."voice"
FROM "direct_membership" dm
JOIN "group" g ON g."id" = dm."group_id"
WHERE g."type" = 'section'
  AND g."active"
  AND dm."voice" IS NOT NULL
  AND (dm."end_date" IS NULL OR dm."end_date" > (now() AT TIME ZONE 'Europe/Stockholm')::date)
ON CONFLICT DO NOTHING;
