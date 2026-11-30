-- The VC page's read model over the funds tables (owner, 2026-12-02): one row per firm, shaped like the old `investors` rows so the page needs no new component.
-- Internal data never leaves: no provenance, no source, no quote, no classification, no scope decision. The tables themselves stay closed (RLS, no policy); the view is owned by the table owner
-- and so reads them, and is granted to signed-in users only.
--   headquarters: "City, Country" ONLY when a page says the firm is headquartered there; otherwise "Offices: London, United Kingdom · Paris, France" (never one address picked as headquarters).
--   senior_investors: a number, or NULL (shown as "unknown") when more than 30% of the people have no known role or none were found (rule 19).
--   portfolio_size: how many companies the firm's own page lists (not a count of investments).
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
  (SELECT jsonb_array_length(p.value) FROM fund_provenance p
    WHERE p.entity_type = 'firm' AND p.entity_id = f.id AND p.field = 'firm.portfolio_listed' AND p.valid_to IS NULL
    ORDER BY p.created_at DESC LIMIT 1)                                                                   AS portfolio_size,
  f.stages,
  '{}'::jsonb                                                                                             AS sector_allocation,
  '{}'::text[]                                                                                            AS notable_investments,
  f.sectors,
  f.geographies,
  f.website,
  NULL::int                                                                                               AS tier,
  f.updated_at,
  CASE f.investor_type WHEN 'pe' THEN 'pe' ELSE 'vc' END                                                  AS firm_type,
  f.investor_type,
  f.thesis,
  COALESCE(ppl.leadership, '[]'::jsonb)                                                                   AS leadership,
  COALESCE(ppl.n, 0)                                                                                      AS people_count,
  CASE WHEN COALESCE(ppl.n, 0) = 0 OR ppl.unknown::numeric / ppl.n > 0.3 THEN NULL ELSE ppl.senior END     AS senior_investors,
  f.legacy_investor_ids[1]                                                                                AS legacy_investor_id
FROM fund_firms f
LEFT JOIN LATERAL (
  SELECT count(*) AS n,
         count(*) FILTER (WHERE seniority = 'unknown')         AS unknown,
         count(*) FILTER (WHERE seniority = 'senior_investor') AS senior,
         jsonb_agg(jsonb_build_object('name', full_name, 'role', title) ORDER BY full_name) FILTER (WHERE seniority = 'senior_investor') AS leadership
  FROM fund_people WHERE firm_id = f.id
) ppl ON true
WHERE f.scope_status = 'in_scope';

REVOKE ALL ON vc_directory FROM PUBLIC, anon;
GRANT SELECT ON vc_directory TO authenticated, service_role;
COMMENT ON VIEW vc_directory IS 'The VC page over the funds tables. No source, quote or internal decision is exposed. See docs/vc_funds/collection_rules.md rules 18-19.';
