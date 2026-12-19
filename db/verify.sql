-- Seed assertions. THROW fails the batch, so sqlcmd -b exits non-zero on the first failed check.
SET NOCOUNT ON;

DECLARE @n INT;

SELECT @n = COUNT(*) FROM dbo.plans;
IF @n <> 4 THROW 50001, N'verify: plans expected 4 rows', 1;

SELECT @n = COUNT(*) FROM dbo.members;
IF @n <> 12 THROW 50002, N'verify: members expected 12 rows', 1;

SELECT @n = COUNT(*) FROM dbo.providers;
IF @n < 150 THROW 50003, N'verify: providers expected at least 150 rows', 1;

SELECT @n = COUNT(*) FROM dbo.wellness_programs;
IF @n <> 10 THROW 50004, N'verify: wellness_programs expected 10 rows', 1;

IF NOT EXISTS (
  SELECT 1
  FROM dbo.credentials c
  JOIN dbo.members m ON m.member_id = c.member_id
  WHERE c.email = N'demo.member@example.com'
)
  THROW 50005, N'verify: demo.member@example.com login is missing', 1;

SELECT @n = COUNT(*) FROM dbo.zip_codes WHERE zip IN ('55374', '55369');
IF @n <> 2 THROW 50006, N'verify: zip_codes must contain 55374 and 55369', 1;

WITH zips AS (
  SELECT zip, latitude, longitude
  FROM dbo.zip_codes
  WHERE zip IN ('55374', '55369')
),
types AS (
  SELECT v AS provider_type
  FROM (VALUES (N'medical'), (N'dentist'), (N'vision'), (N'pharmacy')) AS t(v)
),
coverage AS (
  SELECT z.zip, t.provider_type, COUNT(p.provider_id) AS nearby
  FROM zips z
  CROSS JOIN types t
  LEFT JOIN dbo.providers p
    ON p.type = t.provider_type
   AND 2 * 3958.8 * ASIN(SQRT(
         POWER(SIN(RADIANS(p.latitude - z.latitude) / 2), 2)
       + COS(RADIANS(z.latitude)) * COS(RADIANS(p.latitude))
       * POWER(SIN(RADIANS(p.longitude - z.longitude) / 2), 2)
       )) <= 5
  GROUP BY z.zip, t.provider_type
)
SELECT @n = COUNT(*) FROM coverage WHERE nearby = 0;
IF @n > 0 THROW 50007, N'verify: a ZIP (55374/55369) lacks a provider of some type within 5 miles', 1;

SELECT @n = COUNT(*) FROM dbo.claims WHERE member_id = 1;
IF @n <> 5 THROW 50008, N'verify: the demo member expected 5 claims', 1;
SELECT @n = COUNT(DISTINCT status) FROM dbo.claims WHERE member_id = 1;
IF @n <> 5 THROW 50009, N'verify: the demo member claims must cover all 5 statuses', 1;

PRINT 'verify.sql: all checks passed';
