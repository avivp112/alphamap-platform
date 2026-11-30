# Retiring the old `investors` table — what it takes (2026-12-02)

Owner asked to connect the VC page to the new funds tables and, if possible, delete `investors` because it is no longer current.

**Status: the page can read the new tables now; deleting `investors` is not possible yet, because other parts of the platform read it.** Deleting is irreversible; the order below makes it safe.

## What reads `investors` (from the code; the database side is `scripts/sql/vc_funds_investors_dependents.sql`)
| Where | What it uses | What breaks without it |
|---|---|---|
| `src/app/pages/VCs.tsx` via `fetchInvestors()` | the VC directory | the page (done: `?src=funds` reads the new view) |
| `src/lib/supabase.ts` `fetchInvestorTierMap()` | `name`, `tier` (1 = top-tier … 3 = long tail) | the cap-table tab's grading of a round's backers |
| `supabase/migrations/20260701000002_alphamap_fn_fix.sql` (SQL function) | `JOIN investors inv ON lower(trim(inv.name)) = …` → counts of tier-1 / tier-2 / tier-3 backers | **the startup scoring** that counts top-tier backers |
| `src/lib/alphaData.ts`, `src/lib/watchlist.ts` | investors by id (watchlist) | saved investors on a user's watchlist |
| `src/lib/navStats.ts` | the count | the number in the navigation |
| `supabase/functions/chat-analyst/index.ts` | investor lookup | the analyst chat's investor answers |
| `scripts/enrich_investors.ts`, `agent_vcs*.ts`, `clean_narratives.ts`, `backfill_embeddings.ts` | maintenance of the old table | these scripts stop (they would simply be retired) |
| `deal_feed.investor_id` (fund filings) | id of the investor behind a fund filing | the link between a filing and a firm |

## The one thing the new tables do not have: `tier`
The old `tier` (1–3, how top-tier a backer is) feeds the startup scoring. The funds tables have an ACTIVITY tier (how many rounds in the last 24 months), which is not the same thing. Retiring `investors` needs a decision on what replaces the quality tier (computed from the new metrics, or kept by hand per firm).

## Order (each step is reversible except the last)
1. DONE (owner, 2026-12-02) — the VC page reads `vc_directory` by default; `?src=legacy` shows the old directory. The watchlist and "My area" search still read `investors` (they keep investors by its ids).
2. Fill the funds tables for the whole directory (tier 2 = 54 firms next, then the rest of the 558 list as minimal / full) so the page is not a list of 37.
3. Replace the dependents one by one, each on its own: watchlist and `deal_feed` by `fund_firms.id`, the chat analyst, the nav count, and the tier (decision above).
4. Make the funds view the default (remove `?src=funds`); keep `investors` unread for a few weeks.
5. `ALTER TABLE investors RENAME TO investors_legacy_YYYYMMDD` (reversible: rename back) — anything still reading it fails loudly.
6. Only then `DROP` (after a dump of the table is saved).
