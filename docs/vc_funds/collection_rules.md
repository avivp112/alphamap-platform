# Funds — what we collect, how, why and for whom (v2, 2026-11-26)

Approved by Aviv: two depths, non-VC institutions are not skipped, events with valid_from / valid_to. Nothing is written to the database before the open decisions are answered.

## 0. General principles (owner, 2026-12-01)
Every specific rule below is an instance of one of these. **A new error is first matched to a principle; a new rule is added only when none of them covers it** (and then it is a new principle, not a patch for one firm).

| # | Principle | What it means in practice | Errors it already covers |
|---|---|---|---|
| P1 | **Evidence or nothing.** A value exists only with a verbatim quote from the firm's own page. No quote, no value; the model's answer is never the evidence. | `verifyEvidence`; the quote is checked against the page; a person's quote may be the name's card (one line before, two after), never invented | invented names rejected; unsupported sectors, stages, AUM rejected |
| P2 | **The subject is this firm.** A quote counts for a value only when it is about the firm, from a page that is about the firm. | portfolio / news pages are evidence for the portfolio list only; a portfolio company's headquarters is not the firm's; offices listed as filters are not where the firm invests | Felicis "Berlin"; Bain offices as geographies; Canaan geographies from an address |
| P3 | **Match whole words, not pieces.** An item is in a quote when it is there as a word or phrase. | `hasWord`; a full stop at a word's end is not part of it | "AI" in "Domain" |
| P4 | **Say what the page says, no more.** Never infer a stage from a check size, a sector from a company, a type from a tone. A stat or a slogan is not a description. | the quote must say it (stage named, "headquartered in", "founded/began"); the DESCRIPTION is the platform's own sentence, not the site's words (rule 23) | stages not in quote; "83% of our deals"; taglines |
| P5 | **When the page does not decide, keep all or keep none, never pick one.** Several addresses are a list of offices, not one headquarters; a role the page does not give is `unknown`, not a guess. | headquarters only when a page says so; every address is an office; people without a role are kept as `unknown` | WestBridge three offices; Spark / Headline / Transformation people |
| P6 | **Keep the original, add a normalized field.** The title / name stays as written; the field the metrics and the UI use is normalized and rule-based. | `title` + `seniority` (`senior_investor` / `other` / `unknown`); a Partner whose field is not investing is `other` | Peak XV / Insight managing directors; Lux "Partner, Capital Formation / Accounting"; Craft "Partner & COO" |
| P7 | **A number that depends on unknowns says so.** A count is shown only when enough of what it counts is known. | senior investors per firm: a number, or "unknown" when more than 30% of the people have no known role (or none were found) | firms whose team page has no titles |
| P8 | **Computed values are never collected, and never mixed with them.** | `status=computed` rows carry no quote; metrics carry n and coverage | senior-investor count; later all metrics |
| P9 | **Judge before writing, write what was judged.** gate → one dry run → sample → write; the write copies the approved report, it does not re-run the model; a rule change is applied to the existing report first (free) and only what a value and its quote cannot decide is re-asked, in a separate run. | `funds_rules_replay.ts`, `FIELDS=` | runs differ from each other (sectors 16 → 16 → 13): the approved run is the one written |
| P10 | **A rejection must be explainable.** Every rejected value keeps the model's quote and a reason, so a wrong rejection can be found in the sample. | `dropped.quote`, the REJECTED group of `funds_sample.ts` | contact / pitch rejections, founding statements |

## 1. Customers and what each needs
| Customer | Question | Needs |
|---|---|---|
| Small funds (first) | How do I compare to my peers? Who will lead my portfolio's next round? | firm profile, peer sets, an investments table with role and source, computed metrics with n |
| Sales teams (first) | Which companies just raised, who backs them, who is "hot"? They care about the company; the fund is a signal | every institution that appears in rounds (minimal depth), role in the round, round date, "the backer closed a fund" |
| Larger funds, corporate growth teams (later) | peer intelligence, M&A / partnership targets | same data, wider coverage, CVC links |

Both first customers lean on the same table: **investments with a role and a source.**

## 2. Scope of entities
- **In:** VC, CVC, micro-VC, accelerator, PE, family office — institutions only. Non-VC institutions enter at **minimal depth** with the type marked; they are not skipped.
- **Out for now:** private individuals and angel networks / syndicates. Stage 0 marks them (`individual`, `angel_group`) and creates no entity. The name stays as written in the round; nothing in existing data is deleted.
  `individual` is set automatically only for a rarely-seen name that looks like a person and is not on Aviv's list; a frequent one stays `possible_individual` for the manual pass (firms named after people look like persons).
- **Identity** is by domain (the list's website), or full name + city. Never by name alone.

## 3. Two depths
| | Minimal | Full |
|---|---|---|
| Who | any institution seen in rounds | the 558 on Aviv's list that are also at the top of the rounds; then the rest of the list |
| Fields | name, domain, investor type, name key | everything below |
| Built when | right after stage 0 | after stage 0, in priority order (section 8) |

## 4. Fields — firm (full depth), by tier of source: the firm's own site → registry → press
| Field | Source | Rule | Why / for whom |
|---|---|---|---|
| investor_type | About page + Form ADV; decision saved | 6 types; out-of-scope listed for Aviv | the main filter for everyone; peer sets |
| description, thesis | About / Strategy | quote; the firm is the subject ("we", its name) | context; thesis-vs-behaviour gap |
| HQ, offices | contact page, Form ADV, registers | city + country, or "headquartered in"; latest dated statement wins | peers by geography |
| founded_year | About, registers, press | quote | peers |
| stages, sectors, geographies | Strategy / FAQ | only what the firm states; the same sector taxonomy as companies | peers; fit; thesis vs actual |
| check size | site, press | as written; weak | fit |
| AUM | Form ADV, site, press | as written + the source's date; latest wins | scale; never confused with a fund's size |
| people (team) | Team page | full name + title exactly as written + normalized `seniority` (`senior_investor` / `other` / `unknown`), see rule 17 | who to talk to; "Senior investors" in the report and the UI, not "Partners" | company site (team) |
| partner background | Team page | former founder / operator, only as the page says | founders' interest |
| team size | Team page, Form ADV | only when the page is complete | scale |
| accepts pitches + url | site | a form or general address the firm publishes; no personal emails or phones | practical for founders |
| news | press | weak, last | — |

## 5. Fields — fund vehicle
Name + number; size **only** with "final close" / "closed" / "raised", or Form D total sold; `target_size` and `first_close` separately; vintage (Form D first sale); status; LPs only from public sources; performance (IRR / TVPI / DPI) only from official public-pension reports, always with as-of — never from press. For: peers by vintage; "fresh money" signal.

## 6. The investments table (the key table)
One row per (round, investor name). Raw name kept; linked to an institution when resolved. Individuals and angel networks get no row.
- **Role** — `lead` / `co_lead` / `participant` only from explicit words ("led by", "co-led", "with participation from") in a source that attributes the action to **that** investor; otherwise `unknown`. Every role has a `role_source`:
  - `verified_quote` — a source and a quote exist;
  - `legacy_unverified` — every lead that exists today (98.6% have no source). Moved into the table, **never counted in a metric, never shown as a fact**;
  - `none` — no role claimed.
- A portfolio page gives no date and no round: such a row has no `investment_date` and never enters pace metrics. Portfolio status active / exited only if the site separates them; otherwise `listed_in_portfolio` + scan date.
- Company match: domain, or full name + city; unclear → waitlist, never an assumed link.
- Debt is not a round (`capital_type`).

## 7. Role verification run (proposal — not run, needs approval)
**Goal:** turn `legacy_unverified` leads into `verified_quote` roles, or leave them `unknown`.
**Method (the same as company enrichment):** per round, read the round's own `source_url` first (free), then press and articles about the round (up to 8, `MAX_ARTICLES=8`); a model extracts, per investor, `lead` / `co_lead` / `participant` **with a verbatim quote** about that investor; the quote is verified against the page (translated first if not English); the sentence's subject must be that investor (rule 8: "Led by X with participation from Y and Z" yields three separate roles).
**Order:** (1) rounds from the last 12 months, (2) 12–24 months, each ordered by how often the round's investors appear in stage 0; older rounds later.
**Process:** dry run → sample → write, with the regression gate, the 5% error threshold per field, and a field held on its own.
**Cost and volume:** the number of rounds comes from Query C in `scripts/sql/vc_funds_stage0_names.sql`. Estimate: about $0.012 per round on Haiku (the v2 figure per company; an assumption until a 3-fund dry run measures it), search extra; e.g. 3,000 rounds ≈ $36 before search. I will give the real figure from Query C and a measured sample before any paid run.

## 8. Who gets full depth first
After stage 0: funds that are **both** on the list of 558 **and** near the top of the rounds. Frequent institutions that are not on the list go to an **addition queue** that is shown to Aviv — nothing is built for them until he approves.

## 9. Form D (fund filings) → firm
A filing has no website, so the match is in steps and one signal is only a candidate:
1. the fund name cleaned of "Fund III", "L.P." equals a firm name (signal `name`);
2. the filing's related persons appear **by full name** on the firm's team page (signal `related_persons`), or the filing's address equals an office of the firm (signal `address`).
`confirmed` needs the name plus one of the others; a single signal stays `candidate`. Stored in `fund_filing_links`; `vc_fund_filings.investor_id` (name-only, 0.4% linked) is not used. Note: the stored filings start 2026-06-01, so vintage history needs a Form D backfill (stage 3).

## 10. Events and history
`fund_events`: fund opened / closed, partner joined / left, new office, investment, exit, thesis changed, rebrand, merger, closure — each with a date, a source and a quote (`fund_provenance`, `entity_type='event'`). Every value has `valid_from` / `valid_to`; an old value is closed, never deleted. Provenance keeps `retrieved_at` and `match_method`.

## 11. Computed metrics (never collected) — each stored with n and coverage
Deals in the last 12 / 24 months and the trend; new vs follow-on; lead rate; mix by stage / sector / geography and the gap between thesis and behaviour; top co-investors; graduation rate (next round within 24 months); exits and closures (from company status); time to the next round; peer comparison by stage, geography, vintage. Below the minimum n a metric is not shown. A metric also carries the share of the firm's rounds the database knows: weak coverage = an estimate, not a fact.
Only `fund_investments_for_metrics` feeds them (verified roles, resolved institutions).

## 12. Products from this data
1. **Peer benchmark** for small funds (first).
2. **Backers of a company** for sales teams: who invested, who led (when verified), when, and whether the backer is active.
3. **"The investor closed a fund"** alert. A new fund goes mostly to **new investments**, not to follow-on in its existing portfolio — so this is a signal about the **investor** ("will invest now in new companies in sector X"), not about its portfolio companies. Needs the Form D link (section 9).
4. Later: active-investor finder, warm paths by co-investment.

## 13. Not collected
LinkedIn / Glassdoor scraping; paid databases; performance from press; fund size from "target" language; private emails, phones and addresses; angel individuals and networks; dry-powder estimates until fund size and deployed capital per fund are known.

## 14. Stage-0 decisions of Aviv (2026-11-28) — how names become entities
Source files: `docs/vc_funds/stage0/decisions/` (review_top_decided.csv, queue_prioritized.csv, queue_removed_on_list.csv). Draft output: `docs/vc_funds/stage0/alias_draft/`.

1. **Aliases (`fund_name_aliases`).** `decision` on a row: `separate` = a canonical entity, `same: X` = an alias of X, `not_institution` = out. `candidate_decisions`: `→ same` (same as the row's canonical, or as X if the row is `same: X`), `→ same: X`, `→ separate` (never merged), `→ לבדוק` (not merged; kept as a candidate pair in `fund_alias_candidates`), `→ not_institution`, `→ פיצול` (two investors in one name).
2. **Contradictions are not merged.** An alias sent to two different canonicals, or two names pointing at each other (Greylock ↔ Greylock Partners, Mayfield ↔ Mayfield Fund: one source says the list name is canonical, the other says the short name) — listed in `alias_contradictions.csv` for Aviv.
3. **No automatic merge by `same_loose_key`, `typo`, `token_prefix`, `initialism`.** They only propose candidates (IVP ≠ Insight, PNC ≠ Point Nine, Kindred Capital ≠ Kindred Ventures, TechStart ≠ Techstars, Accel-KKR ≠ Accel, Matrix Capital Management ≠ Matrix Partners). Automatic merge: legal suffixes only (LLC, L.P., Ltd, Inc, GmbH) and the rest of the name identical.
4. **Renames keep history.** A former name is an alias with `valid_to` **only when the date is known**; a year in Aviv's note goes to `valid_to_note`, never invented as a date. Historical rounds stay linked to the canonical entity and the name as written is kept (`investor_name_raw`). Notes about GGV, Matrix India → Z47, Sequoia China → HongShan stay in `note`.
5. **A fund vehicle merges into its management company** (Softbank Vision Fund 2 → SoftBank Vision Fund, Accel Leaders Fund → Accel, TPG Rise → TPG, Glilot+ → Glilot Capital Partners). The original name is kept in `fund_investments.fund_vehicle_name`: the product "the investor closed a fund" needs it.
6. **`parent_id` links a corporation to its investment arm; they are never merged:** Google ← GV, Gradient Ventures, Google for Startups · NVIDIA ← NVentures · Goldman Sachs ← Goldman Sachs Asset Management · Bain Capital ← Bain Capital Ventures · EQT ← EQT Ventures · SoftBank Group ← SoftBank Vision Fund, SoftBank Ventures Asia · Microsoft ← M12 · Temasek ← Vertex Ventures (each region its own entity). File: `parent_links.csv`.
7. **Multi-name splitting** — beyond commas, also on " and " / " & ", only when EVERY part is a name already seen as an investor ("New Enterprise Associates (NEA) and SR One" → two). Never "Kohlberg Kravis Roberts & Co.", "Caufield & Byers", "Hellman & Friedman". Leftovers of parsing ("Capital") and people ("Google (via executives)") are `not_institution`; "Gigi Levy-Weiss (NFX)" moves to NFX.
8. **Uncertain (`לבדוק`) never merges** (25 pairs in `alias_uncertain.csv`).
9. **The classifier.** Aviv's decisions beat every heuristic (`class_overrides.json`, saved in `fund_name_decisions`). Heuristic precision is measured, not assumed: `class_sample_30.csv` is the check.
10. **Build queue.** Tiers (rule verified against Aviv's 235 tiered rows): `1_full_now` = rounds_24m ≥ 4, or ≥ 3 with rounds_12m ≥ 3 · `2_full_next` = 24m 2–3 · `3_full_later_inactive` = 24m 0–1; only institutions with 5+ rounds. `minimal_only` (CVC, corporates, PE/growth, sovereign, banks, accelerators), `check_identity` (verify identity first), `exclude`. **Y Combinator is the one accelerator with a full profile (tier 1).** Aviv's `type` is manual: if a firm's own site shows another type it is flagged to Aviv and not changed.
11. **Counts after merging.** The draft counts are sums of names (a round naming two aliases is counted twice). The exact counts per canonical entity — and any tier change — come from Query D (`scripts/sql/vc_funds_stage0_rounds.sql`) and `scripts/vc_funds_queue_recompute.ts`; equity rounds only.
12. **Classifier (Aviv's review of 30 sampled names, 2026-11-28).** Measured: 14 of 20 "individual" were people (70%), 10 of 10 "angel_group" correct. Changes: `individual` only for a first + last name with no organisation word (added: Grupo, Group, Enterprises, Impact, Fellowship, Foundation, Union, Council, Ministry, Agency, Network, Fund, Holdings, Ltda, S.A., GmbH); everything else is `institution_candidate`. `Business angels` / `Business angels (N)` = `generic_description`: linked to no entity, N kept only as information on the round. No further investment in the classifier: every name in the sample has 1–2 rounds and no name below 5 rounds enters the build queue.
13. **Exact counts (Query D, 17,450 name-round rows, 7,579 rounds, equity rounds only for activity).** Merging aliases changes the round count of only two queue entities (Unusual Ventures 15 → 14, EQT Ventures 20 → 19). Tier changes after the exact recount: DCVC 2 → 1, Wing Venture Capital 2 → 1, F-Prime Capital 3 → 2.
14. **One domain = one entity (Aviv, 2026-11-28).** Records that share a domain are one entity (Headline Asia + Headline Israel → Headline; Ventech DACH → Ventech; every Pitango fund → Pitango, the fund name in `fund_vehicle_name`; Antler Australia → Antler). Independent regional funds with their OWN domain stay separate (Vertex Ventures China / Israel; parent: Temasek). Two list records can be one entity, so `fund_firms.legacy_investor_ids` is an array. Pairs that share a domain but are clearly different firms (Target Ventures (Stuttgart) / Target Global; Nagoya University VC / Nippon VC) are NOT merged: likely a wrong website in the list — asked to Aviv (`duplicate_domains.csv`).
15. **Websites are verified, not assumed.** `scripts/vc_funds_check_sites.ts` (run in Cloud Shell): status 200, same registrable domain after redirects, the firm's name on the page, not parked. A flag is a question for a person, not a verdict.
16. **Stage 2 — firm level, dry run (built).** `scripts/funds_enrich.ts`: reads the firm's OWN pages (home, about, team, portfolio, strategy, funds, news, contact — `lib/funds/firmPages.ts`; v2's company page list treats /portfolio as third-party, for a fund it is the evidence), one forced-tool extraction, and verification in code. Verified: the source exists; the quote is in the page (translated first if not English); the value is in the quote; the firm is the subject (on its own site the structure of the site is enough). Specific rules: HQ needs city AND country in the quote or an explicit "headquartered / based in"; AUM as written with the date the source gives; a stage is kept only if the quote names it; sectors / geographies item by item; partners full names only, titles as written, counted only Partner / General / Managing / Founding; portfolio `active` / `exited` only when the page separates them, otherwise `listed_in_portfolio`; the investor type is a hint compared with Aviv's type and never changes it. Cost is estimated before the run; `GO=1` is required to spend; `MAX_COST` stops new firms; `DRY_RUN=false` is refused until the sample is approved.

17. **Senior investors (owner, 2026-11-26 → 2026-11-30).** The title is kept as written; `seniority` is the normalized field.
    - `senior_investor`: any Partner on the investing side (General / Managing / Founding / Investment / plain Partner, "Partner, Healthcare"), a Managing Director on the investing side, and the firm's founder with an investing role ("Founder and Investor").
    - `other`: "Managing Director, <Finance / Platform / Operations …>", Director alone, Operating / Venture / Advisory Partner, Scout, EIR, Limited Partner, "Partner, <non-investing field: Capital Formation, Investor Relations, Research, Platform, Talent, Marketing, Operations, Finance, Legal, Community>", Partner Relations / Acceleration / Partnerships, Emeritus / retired / former, Principal, VP, Associate, Analyst, staff.
    - `unknown`: the page gives no role next to the name, or the "title" is a group label of the page (Early, Growth, Investment Team, All). The person is kept; the title is stored empty.
    - Why not "by the word Partner": Peak XV's site says "INVESTMENT TEAM: MANAGING DIRECTORS" and Insight Partners' seniors are MDs; a count by the word would give them 0.
    - A person's quote is the name's line, or its card (one line before, two after, verbatim from the page) when the name and the title sit on separate lines. A name that is not on the page is rejected.
    - Proposed schema change: `docs/vc_funds/proposed_migration_seniority.sql` (not applied).

18. **Offices and headquarters (owner, 2026-12-01; P2, P5).** `office` = every address the firm's pages show, one entry per office (`City, Country`, address as written); never one picked as headquarters. `headquarters` is filled only when a page says in words that this is the headquarters / head office / that the firm is headquartered or based there (or labels the address as headquarters). Otherwise headquarters stays empty and the UI shows "Offices". WestBridge: three addresses (Mauritius, Bangalore, San Mateo), no statement → headquarters empty, three offices.
19. **Unknown roles in the display (owner, 2026-12-01; P7).** People whose page gives no role are written (title empty, `seniority=unknown`). If more than 30% of a firm's people are `unknown`, the number of senior investors is shown as "unknown", not as a count. Stored as a computed value (`senior_investors`, with n, senior and unknown).
20. **Contact (P4, P10).** `general_contact` = a general address the page publishes; `accepts_pitches` only when the quote itself invites pitches; a bare link to a contact page is not stored.
21. **Per-firm coverage before totals (P9, P10).** A report is judged first per firm: a page of a kind was read but nothing was taken from it (a team page and no people) is a gap, however good the totals look (`funds_report_analyze` section 0). A gap is closed by a separate small run on one field (`FIELDS=partners`, `FIELDS=offices`), never by a full re-run; a rule change is first applied to the existing report (`funds_rules_replay.ts`).
22. **Offices without a country in the quote.** The city is the fact; the country the model gives is kept and marked `country_basis=given_by_model_not_in_quote`. The headquarters is never derived from it.
23. **The description is the platform's (owner, 2026-12-01; P8).** A fund's description is not copied from its site (a tagline, a statistic, a mood): the platform describes every fund in one fixed structure, built from verified fields (`lib/funds/describe.ts`):
    "<Name> is a <kind of firm> [headquartered in <place — only when a page says so>] [investing at the <stages> stage(s)] [in <sectors>] [across <geographies>]. [Founded in <year>.]"
    A fact the pages do not state is left out, never filled; without the kind of firm (Aviv's type first, then the site's) and at least one of stage / sector / geography there is no description. It is a computed value (no quote of its own; it lists the fields it was built from). The site's own description / thesis are no longer asked from the model; old ones are kept as `self_description` / `self_thesis` (evidence, never shown).
24. **Thesis (owner, 2026-12-01; P1, P8).** The investment thesis is the platform's, not the site's words: up to 4 `thesis_point` rows per firm, each a neutral third-person restatement (3–30 words, no "we") that carries only what its **verbatim quote** says (checked: at least 60% of the point's content words are in the quote; the quote is on the firm's own non-portfolio, non-news page). Source and quote are stored for every point, like any other value; a slogan that says nothing about how or what the firm invests yields no point.
25. **Provenance of computed values (P1, P8).** A computed value (description, senior-investor count) lists each input as `field@row-id`; that row holds the input's source and quote (a kind of firm from Aviv's list is `type@aviv_list`). Nothing computed stands without a chain to quotes.
26. **A thin team or portfolio page** (a page that comes back with almost no text) is read again in a browser engine (Jina `X-Engine: browser`); a page that still has no text for people (images only) stays without people, never guessed.
27. **Layers of approved reports (P9).** Several approved dry-run reports can stand for one firm (a full run, then runs for one field). Lists — people, offices, the portfolio as listed — are UNITED over the layers by name (each item has its own source and quote, and the model's list varies from run to run, so a later, shorter list never removes anyone); single values and sets (founding year, stages, the thesis points) are the last layer's. A person found twice is once; the row that knows the role wins over the one without. `scripts/funds_write.ts` (dry by default) prints what would be written; writing needs `WRITE=1 CONFIRM=<number of firms>`, the funds migration and the seniority migration applied by Aviv, and a commit that is on the server.
28. **Owner decisions of 2026-12-02 (review of 10 firms).**
    - `investor_type` has `growth` (Series A through Pre-IPO, no control buyouts): Washington Harbour Partners.
    - Stages: a RANGE in the quote is every stage in it ("Series A through Pre-IPO", "from seed to IPO"; "Seed. Venture. Growth." adds Series A and B; "Inception" is Pre-Seed; "every / all stages" is Seed to Growth). The firm's own pages are also scanned for a sentence that states two or more stages; every stage row keeps its own quote. `early-stage` is NOT a stage: it is kept as `stage_band = early` (Z47), never mapped to Seed / Series A.
    - `founded_year` = the year the firm began operating as an independent VC under its current name; earlier roots (Bessemer 1911) go in `origin_year`. When the site does not state the spin-out year, `founded_year` stays empty.
    - A firm-level fact (founding year, AUM, stages, offices …) is never taken from a portfolio or news page unless the quote opens with we / our / the firm's full name.
    - A thesis point may contain only what its quote says (80% of its content words must be in it).
    - A Partner whose own job is a chief / head of something that is not investing (IR, product, people, operations) is `other`, unless General / Managing / Founding Partner.
    - The write applies the CURRENT rules to every report layer (`reapplyRules`), whenever the run was made.
    - The VC page shows no portfolio count until the lists are complete (`vc_directory.portfolio_size` is NULL).
29. **Owner review of 10 tier-2 firms (88 right / 14 wrong, 2026-12-02).** Every rule is an instance of P1–P10:
    - Stage dictionary: `formation capital`, `first check` = Pre-Seed; `through to public markets` ends the range at Growth; a range that starts with a term we do not know ("from idea to Series A") is FLAGGED, never cut and never accepted (P5).
    - A firm's POLICY (stages, sectors, geographies, check size, band) is never read from a news item or from one company's page of the portfolio (a deal is a deal): `/news/…`, `/portfolio/<company>`. The pages `/investments`, `/portfolio` themselves may state the approach.
    - A thesis point's quote must speak for the firm (we / our / us / its name) and must not be someone's words in quotation marks (M13 "They are often early…"; Oak partner quote).
    - Facts a thesis quote says in passing are read for the firm too: a check size ("checks ranging from $1M to $100M"), the places the founders it backs come from ("Israeli founders" → Israel; "North American and European companies" → North America, Europe), stages and the early-stage band. Also done on reports made before the rule (replay).
    - "MAIN OFFICE" is an explicit headquarters label; a person's title may be in an image's alt text (Red Dot) and is then quoted from it.
    - `Partner, Propulsion` (a platform team) and `AI Partner` (practitioners who invest alongside the fund, like a Venture Partner) are `other`.
    - Sectors and geographies: every item of an enumeration ("healthcare and financial services" = two) is asked for separately.
30. **A title that names another organisation is not a role in the firm (8VC, 2026-12-02; P2).** "Managing Director, Granaria Holdings", "Founder, Intuit", "VC, Magi Ventures": the person is an advisor / investor / friend of the firm that its page lists (8VC's page shows Scott Cook, Leonardo DiCaprio): `role_class = advisor`, `seniority = other`. The firm's own name after the comma is its own ("Partner, Bain Capital Ventures"). Only clear company words count (Holdings, Ventures, Inc, Labs, Bank …): "Capital Markets" and "Fund Operations" are fields.
    **A team page whose images carry only names** (Ballistic, Headline, Transformation, Spark: also in the alt text) gives `unknown` roles; they stay unknown and the senior-investor count is shown as unknown (rule 19). The person's own page is not read.
31. **The old list brought in without duplicates (owner, 2026-12-03).** `scripts/funds_import_legacy.ts` creates a MINIMAL firm (name, website, old id; nothing else is copied) only for a list record that is NOT already an entity we hold. Checks, in order: already linked by id; the same domain as a firm → linked, not created; one stage-0 entity (a name and its aliases, `canonical_entities.csv`) → ONE firm, even on different websites, linked to the firm if it is already written; the same entity as a firm of the enriched lists (tier 1, tier 2, batch 3, with their aliases) → not created; a name that differs from a firm only in generic words (Capital / Ventures / Partners) → HELD for a person (`CREATE_ANYWAY` confirms); candidates without an entity (`HOLD`) and names that are not institutions → skipped. The dry run prints every held record.
32. **Owner decisions of 2026-12-04 (batch-3 review).**
    - The VC page lists ONLY firms with a profile (`depth = full` and at least one enriched value); a firm that is only a name and a website is hidden (view `vc_directory`), and appears by itself once it is enriched.
    - `senior_investors` is "unknown" (NULL) whenever people were found and none is a senior investor, as well as above 30% unknown roles: never 0.
    - A list of `# tags` or a numbered navigation ("Making (01) Moving (02)") is not the firm's sectors (BoxGroup, Maniv).
    - `does_buyout` (Battery): the firm also makes control / buyout investments; a fact with its own source.
    - **Owner facts** (`docs/vc_funds/owner_facts.csv`): what the owner supplies from a source the pipeline cannot read (a fund-closing press release). A row needs the page address and the sentence (P1); a row without either is not used. Loaded last, not re-judged by the rules, it REPLACES the extracted value of that field for that firm. Names of GPs from a fund-closing press release go in the same file (`field = partner`).
