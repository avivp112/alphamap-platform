# Funds project — status (2026-11-29)

**Done**
- Stage 0 on the real names (7,593 names → institutions / individuals / angel groups / placeholders); aliases draft (194 aliases, 110 entities, 0 contradictions); 25 uncertain pairs kept apart; parents (investment arms) linked; queue v2 (exact counts, 3 tier changes).
- Schema: `supabase/migrations/20261210000000_funds_schema.sql` (+ rollback). Tested on Postgres 16; **applied by Aviv in Supabase on 2026-11-29**.
- Tier-1 websites: 37 given by Aviv, 37/37 confirmed (32 by the automatic check, 5 by hand).

**Built (2026-11-29/30), dry run only, offline-tested (117 tests):** the firm-level enrichment — `lib/funds/{firmPages,firmExtract,firmRun,firmReport,partners}.ts` and `scripts/funds_enrich.ts`. It imports v2's modules (evidence, sources, recorder, translate, searchProviders) and edits none of them. Estimate for the 37 tier-1 firms: about $0.09–0.25 (Haiku 5.5, pages read free). Nothing is written to the database; the report is `cache/funds_runs/<label>/firms_report_dry.csv`.

**Waiting**
- ~~Merge of **GitLab `main`** (not the GitHub v2 branch: the GitHub copy lags; GitLab main already holds the v2 modules and is 345 commits ahead of GitHub main) into `claude/vc-funds`, from Cloud Shell; checked beforehand with `git merge-tree`: no conflicts, no path collisions, latest migration on main is 20261206 < 20261210. Then push to GitLab and open the MR into `main`.
- Two list records that share a domain with another firm are CANDIDATES WITHOUT AN ENTITY (owner, 2026-12-03): Target Ventures (Stuttgart) (Target Global, Berlin 2012 / or Target Partners, Munich 1999?) and Nagoya University VC (a university fund of Nippon VC / NVCC?). Not created, not merged; decided from their rounds (`scripts/sql/vc_funds_two_candidates.sql`). Ventech + Ventech DACH = one entity (DACH is the Munich office's area); Ventech China is a sister company, a separate entity if it appears.
- Pitango, Antler Australia, Headline Asia as list records of existing entities: confirmed.
- Funds enrichment code (extract, verify, write to `fund_provenance`) — after the merge.
- Keys (Serper, Anthropic) through the secure form, with a cost estimate, before the first paid dry run.

**Rules that hold**: nothing is written to the database before a dry run, a sample and Aviv's approval; no v2 file is edited; wet runs only after the regression gate and acceptance checks, from a commit that is on the server.

**Working rule (Aviv, 2026-11-30):** everything pushed to GitHub is also pushed to GitLab (`claude/vc-funds` on both; the MR is on GitLab, into `main`).

## MUST DO when enough funds are enriched — the platform runs on ONE source (owner, 2026-12-02)
Aviv: "the system must work as one unit — no errors, no gaps, no page reading one table while another reads a different one, when in fact it is the same page / the same fund."
**Remind him** once the tier-2 (54) run is done and the VC directory is wide enough. What is still on the old `investors` table while the VC page reads the funds tables:
- Watchlist (`src/lib/watchlist.ts`, `alphaData.ts`) and "My area" search (`MyArea.tsx`, `WatchlistTab.tsx`) — they keep an investor by its id in `investors`; on the VC page "Add to Watchlist" is hidden for a firm without a record there (only Headline, Bessemer now).
- `fetchInvestorTierMap()` (cap-table tab) and the startup scoring SQL function that JOINs `investors` by name for tier 1/2/3 backers — the funds tables have no quality tier yet (decision needed).
- Nav count (reads the new view, falls back to the old), the analyst chat (`supabase/functions/chat-analyst`), `deal_feed.investor_id`, and the maintenance scripts of the old table.
Done = one entity (`fund_firms.id`) behind every page; then `investors` is renamed, and only later dropped. Plan: `docs/vc_funds/investors_table_retirement.md`; audit query: `scripts/sql/vc_funds_investors_dependents.sql`.
