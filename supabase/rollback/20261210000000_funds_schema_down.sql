-- Rollback of 20261210000000_funds_schema.sql: drops only what it created. Run only after the owner approves.
DROP VIEW  IF EXISTS fund_investments_for_metrics;
DROP TABLE IF EXISTS fund_metrics, fund_waitlist, fund_filing_links, fund_events, fund_investments, fund_performance, fund_lps,
                     fund_people, fund_vehicles, fund_alias_candidates, fund_name_decisions, fund_name_aliases, fund_firms, fund_provenance CASCADE;
