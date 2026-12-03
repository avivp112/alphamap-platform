-- Owner decisions 2026-12-04. Safe to run once; repeatable.
--  * The VC page lists ONLY firms with a profile: depth = 'full' AND at least one enriched value (a firm that is only a name and a website is hidden). A firm enriched later appears by itself.
--  * senior_investors: NULL ("unknown") also when people were found but none is a senior investor: never 0.
--  * does_buyout: the firm also makes control / buyout investments (Battery), a fact with its own source.
ALTER TABLE fund_firms ADD COLUMN IF NOT EXISTS does_buyout boolean;

CREATE OR REPLACE VIEW vc_directory AS
SELECT
  f.id,
  f.name,
  lower(regexp_replace(regexp_replace(f.name, '[^A-Za-z0-9]+', '-', 'g'), '(^-|-$)', '', 'g'))            AS slug,
  f.description,
  f.founded_year,
  CASE
    WHEN f.hq_city IS NOT NULL THEN f.hq_city || COALESCE(', ' || f.hq_country, '')
    WHEN jsonb_typeof(f.offices) = 'array' AND jsonb_array_length(f.offices) > 0 THEN
      'Offices: ' || (SELECT string_agg(COALESCE(o->>'city' || ', ', '') || COALESCE(o->>'country', ''), ' · ') FROM jsonb_array_elements(f.offices) AS o)
  END                                                                                                     AS headquarters,
  f.aum_text                                                                                              AS fund_size,
  f.check_size_text                                                                                       AS typical_check_size,
  NULL::int                                                                                               AS portfolio_size,
  f.stages,
  '{}'::jsonb                                                                                             AS sector_allocation,
  '{}'::text[]                                                                                            AS notable_investments,
  f.sectors,
  f.geographies,
  f.website,
  NULL::int                                                                                               AS tier,
  f.updated_at,
  CASE f.investor_type WHEN 'pe' THEN 'pe' WHEN 'growth' THEN 'growth' ELSE 'vc' END                           AS firm_type,
  f.investor_type,
  f.thesis,
  COALESCE(ppl.leadership, '[]'::jsonb)                                                                   AS leadership,
  COALESCE(ppl.n, 0)                                                                                      AS people_count,
  CASE WHEN COALESCE(ppl.n, 0) = 0 OR ppl.senior = 0 OR ppl.unknown::numeric / ppl.n > 0.3 THEN NULL ELSE ppl.senior END     AS senior_investors,
  f.legacy_investor_ids[1]                                                                                AS legacy_investor_id,
  f.stage_band,
  f.origin_year,
  f.does_buyout
FROM fund_firms f
LEFT JOIN LATERAL (
  SELECT count(*) AS n,
         count(*) FILTER (WHERE seniority = 'unknown')         AS unknown,
         count(*) FILTER (WHERE seniority = 'senior_investor') AS senior,
         jsonb_agg(jsonb_build_object('name', full_name, 'role', title) ORDER BY full_name) FILTER (WHERE seniority = 'senior_investor') AS leadership
  FROM fund_people WHERE firm_id = f.id
) ppl ON true
WHERE f.scope_status = 'in_scope'
  AND f.depth = 'full'
  AND (f.description IS NOT NULL OR f.thesis IS NOT NULL OR cardinality(f.stages) > 0 OR cardinality(f.sectors) > 0 OR cardinality(f.geographies) > 0
       OR f.hq_city IS NOT NULL OR f.offices IS NOT NULL OR f.founded_year IS NOT NULL OR COALESCE(ppl.n, 0) > 0);

REVOKE ALL ON vc_directory FROM PUBLIC, anon;
GRANT SELECT ON vc_directory TO authenticated, service_role;
COMMENT ON VIEW vc_directory IS 'The VC page over the funds tables. No source, quote or internal decision is exposed. See docs/vc_funds/collection_rules.md rules 18-19.';
