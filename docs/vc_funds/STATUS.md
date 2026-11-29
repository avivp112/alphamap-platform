# Funds project — status (2026-11-29)

**Done**
- Stage 0 on the real names (7,593 names → institutions / individuals / angel groups / placeholders); aliases draft (194 aliases, 110 entities, 0 contradictions); 25 uncertain pairs kept apart; parents (investment arms) linked; queue v2 (exact counts, 3 tier changes).
- Schema: `supabase/migrations/20261210000000_funds_schema.sql` (+ rollback). Tested on Postgres 16; **applied by Aviv in Supabase on 2026-11-29**.
- Tier-1 websites: 37 given by Aviv, 37/37 confirmed (32 by the automatic check, 5 by hand).

**Waiting**
- Merge of the v2 branch into `claude/vc-funds` (needs Aviv's git push; the Claude container may not run it).
- Two pairs that share a domain but are different firms: Target Ventures (Stuttgart) / Target Global; Nagoya University VC / Nippon VC.
- Pitango, Antler Australia, Headline Asia as list records of existing entities: confirmed.
- Funds enrichment code (extract, verify, write to `fund_provenance`) — after the merge.
- Keys (Serper, Anthropic) through the secure form, with a cost estimate, before the first paid dry run.

**Rules that hold**: nothing is written to the database before a dry run, a sample and Aviv's approval; no v2 file is edited; wet runs only after the regression gate and acceptance checks, from a commit that is on the server.
