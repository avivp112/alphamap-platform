-- PROPOSAL (not applied, not in supabase/migrations): normalized seniority on fund_people (owner decision 2026-11-30).
-- The title stays as written; `seniority` is what metrics and the UI use ("Senior investors"). role_class keeps the old split and gains 'unknown'.
-- To be applied together with the write module, after the sample is approved. Additive: no data is touched.
ALTER TABLE fund_people ADD COLUMN IF NOT EXISTS seniority text NOT NULL DEFAULT 'unknown' CHECK (seniority IN ('senior_investor','other','unknown'));
ALTER TABLE fund_people DROP CONSTRAINT IF EXISTS fund_people_role_class_check;
ALTER TABLE fund_people ADD CONSTRAINT fund_people_role_class_check CHECK (role_class IN ('partner','venture_partner','advisor','eir','operating_partner','other','unknown'));
-- the title may be empty when the page gives no role next to the name (a group label such as "Early"): then role_class='unknown', seniority='unknown'
ALTER TABLE fund_people ALTER COLUMN title DROP NOT NULL;
