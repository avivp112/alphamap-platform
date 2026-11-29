# Funds project — status (2026-11-29)

**Done**
- Stage 0 on the real names (7,593 names → institutions / individuals / angel groups / placeholders); aliases draft (194 aliases, 110 entities, 0 contradictions); 25 uncertain pairs kept apart; parents (investment arms) linked; queue v2 (exact counts, 3 tier changes).
- Schema: `supabase/migrations/20261210000000_funds_schema.sql` (+ rollback). Tested on Postgres 16; **applied by Aviv in Supabase on 2026-11-29**.
- Tier-1 websites: 37 given by Aviv, 37/37 confirmed (32 by the automatic check, 5 by hand).

**Waiting**
- Merge of **GitLab `main`** (not the GitHub v2 branch: the GitHub copy lags; GitLab main already holds the v2 modules and is 345 commits ahead of GitHub main) into `claude/vc-funds`, from Cloud Shell; checked beforehand with `git merge-tree`: no conflicts, no path collisions, latest migration on main is 20261206 < 20261210. Then push to GitLab and open the MR into `main`.
- Two pairs that share a domain but are different firms: Target Ventures (Stuttgart) / Target Global; Nagoya University VC / Nippon VC.
- Pitango, Antler Australia, Headline Asia as list records of existing entities: confirmed.
- Funds enrichment code (extract, verify, write to `fund_provenance`) — after the merge.
- Keys (Serper, Anthropic) through the secure form, with a cost estimate, before the first paid dry run.

**Rules that hold**: nothing is written to the database before a dry run, a sample and Aviv's approval; no v2 file is edited; wet runs only after the regression gate and acceptance checks, from a commit that is on the server.
