-- vc_funds_stage0_rounds.sql — Query D, READ ONLY. One row per (round, investor name): needed to count rounds exactly after names are merged
-- (a round that names both "Accel" and "Accel Partners" must count once for Accel). Export as rounds_names.csv (about 17,500 rows).
WITH leads AS (
  SELECT fr.id AS round_id, btrim(x) AS name
    FROM funding_rounds fr,
         LATERAL regexp_split_to_table(coalesce(fr.lead_investor, ''),
           '\s*[,;](?!\s*(?:l\.?p\.?|llc|l\.l\.c\.|inc\.?|ltd\.?|llp|gmbh|limited)(?:\s|,|;|$))\s*', 'i') AS x
   WHERE btrim(x) <> ''
), parts AS (
  SELECT fr.id AS round_id, btrim(n) AS name
    FROM funding_rounds fr, LATERAL unnest(coalesce(fr.investors, '{}'::text[])) AS n
   WHERE btrim(n) <> ''
), per_round AS (
  SELECT round_id, lower(name) AS k, min(name) AS name, bool_or(is_lead) AS is_lead
    FROM (SELECT round_id, name, true AS is_lead FROM leads UNION ALL SELECT round_id, name, false FROM parts) u
   GROUP BY round_id, lower(name)
)
SELECT p.round_id, r.startup_id, r.announcement_date, p.name, p.is_lead, r.capital_type, r.round_type
  FROM per_round p JOIN funding_rounds r ON r.id = p.round_id
 ORDER BY p.round_id, p.name;
