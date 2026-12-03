-- READ ONLY. The rounds of the two candidates the owner could not place (2026-12-03), to decide which firm each one is.
-- Target Ventures (Stuttgart): internet / consumer 2012-2016 -> Target Global (Berlin); early technology in DACH -> Target Partners (Munich).
SELECT fr.announcement_date, s.name AS company, fr.round_type, fr.capital_type, fr.lead_investor, fr.investors
  FROM funding_rounds fr JOIN startups s ON s.id = fr.startup_id
 WHERE 'Target Ventures (Stuttgart)' = ANY (fr.investors) OR fr.lead_investor ILIKE '%Target Ventures (Stuttgart)%'
 ORDER BY fr.announcement_date;

-- Nagoya University Venture Capital (NUVC): a university fund that NVCC manages, or a separate firm?
SELECT fr.announcement_date, s.name AS company, fr.round_type, fr.capital_type, fr.lead_investor, fr.investors
  FROM funding_rounds fr JOIN startups s ON s.id = fr.startup_id
 WHERE 'Nagoya University Venture Capital (NUVC)' = ANY (fr.investors) OR fr.lead_investor ILIKE '%Nagoya University Venture Capital%'
 ORDER BY fr.announcement_date;
