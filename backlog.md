# Backlog — findings after the batch-8 sample (owner, 2026-11-19: recorded here, not fixed before the write)

- Humi Series A $15M; Sunrise / 6DG entity; Kontent.ai index-page and cut headline; SAMCO two articles; Snupit eBook; `RETRY_FAILED` wiring.
- WebBank: a bank — written only after Aviv's decision (excluded from batch 8's wet run).
- Punkta (insurance broker, not technology?) and Vibe (technology undetermined): decisions open.
- Headcount point date from a live site: rule open (Aviv).
- Vaulta / Walley name collisions: need a concrete example.
- `acquired` field stays closed until 20 marks at ≥90%.
- Fields held only for "too few values" with 0 errors (company_number, legal_name, registered_address, acquired, …): confirm that this is wanted.
- Oiti Technologies: certiface.com.br blocks (403) — Aviv's list.
- Nordigen, Triskell, Multiable: dry run (`rerun_some`) result to check.

## Maintenance window after batch 10 (owner, 2026-11-19) — each item must pass the regression gate with 0 lost values
- (a) A date read from the page's code is rejected only when another source of the same event gives a date more than 7 days apart. With no contradicting source the date stays.
- (b) A tag whose quote is not the verified description: replace the quote with the verified description when the description supports the tag; delete only when it does not.
- (c) A role that is not in the quote: delete only the role, never the founder. In the gate, founders are compared by name.
- Reverted before the batch 8 write (gate failed with 45 lost values in batches 5-7): the three rules above in their strict form, and the lead-investor cue ("led by") of round 3, which lost Kontent.ai's and ShopX's lead.

## Method of 2026-11-20 (docs/process.md)
- New rules only in a maintenance window (every 4 batches) with Aviv's approval; a rule is aimed at a stated condition, not a global tightening.
- The application does not yet read `field_status` (pilot visibility): the table and the script exist.
- `sample_verdicts.ts`, `reason_marks.ts`, `import_marks.ts`, the old tracker scripts (`field_review*.ts`) belong to the old method and are not part of a batch.

## From batch 8 (2026-11-20)
- `acquired` was not written in batch 8 (0/26) although found for Weezy (Getir, 2021-11-23, CNBC) and Nordigen: in a wet run the news rows are not open, and `acquired` is derived from them.
- Zro: "Av. Brigadeiro Faria Lima" was read as Lima (Peru); it is an avenue in São Paulo.

## Cost reduction (maintenance window, not now — owner, 2026-11-21)
- Any change to which pages are read or which searches run must first pass a `REPLAY_FILL` run that completes the recordings of batches 5–8; only then compare in the gate. The news search stays on (round types and acquired come from it). The attempt of bd5bc10 (Tier 3 extraction off, 10 pages, deep dive for gaps only) lost 57 values in the gate and was reverted.
- Screaming Frog: Will Hodson came back.
- WebBank: must be excluded.
- Paid-for sources (Lendo): to be excluded.

## Founder exclusion (maintenance window, from batch 9 — owner, 2026-11-21)
- When a junk founder is excluded (Buildium / Monteiro, Nuro / Zhu and Ferguson, Travelier / Toister), the company's real founders must not be held back with it. The exclusion has to be by value, not by field.

## From the batch 9 audit (2026-11-23) — for the maintenance window; each must pass the gate
- A grant ("bags $2.5M grant from EC", MinerEye) and a contract ("$318M contract with the U.S. Department of War", Dataminr) are not funding rounds.
- A founder is declared only when the quote attributes the founding to our company: Usersnap's founders came from another blog quoted in a Usersnap post; CorPower's from Oscilla's SEC filing (a founder of another company, Oscilla); Bloom Security's name is not in its quote.
- A founder's title must match its quote (Deliverect: the quote says CTO and CPO, the value CPO and President).
- `acquired` is not written in a wet run (0/348 in batches 8 and 9): it is derived from the news rows, and in a wet run the news rows are not built because the news field is closed (Tier 3). Derive it from the news without writing the news. Found and not written: Buildium (RealPage), Weezy (Getir), Nordigen (GoCardless) and others in pilot_report_dry.csv.

## Added 2026-11-23 (decisions of the owner; not for now)
- Orb (batch 9): the dry report says "acquired by Adyen, 2026-06-11"; the database says active. Orb is one of the five strict-failed companies.
- `acquired` is written to the database (43 of 46 in batch 9; 45 of 46 identical to the reviewed dry report) and does not appear in the wet report: the report is not a full record of what was written. Find where the write takes the acquired value from.
- 75 companies of batch 9 have no HQ city and 73 no country (found for 40). Cause not known.
- The baselines of batches 5–7 hold what today's code extracts from the recordings, not what the wet runs wrote (Humi, Mintifi, Mastertrust, Ruya, Okra, Brighte, Estimote, Conotoxia, Sami, Six Degrees: no provenance row for the values). Missing values are filled by the separate run for missing fields, after the maintenance window.
- startups_search carries the 768-d `embedding` of startups (~25 MB), read by hybrid_lookalikes; leave it unless space needs it, and then change hybrid_lookalikes to read startups.embedding first.
- Travelier (batch 9 preview, 2026-11-24): `startups.founders` holds an entry named "<UNKNOWN>" with no title. Count how many companies have such an entry (`select count(*) from startups where founders::text ilike '%<UNKNOWN>%'`) and remove them in a maintenance window, with the owner's approval.

- (2026-11-23) LinkedIn links of founders and leaders: the component `linkedin_people` has been off since 2026-11-02 ("LinkedIn is never a source for any field"). Stage 2 asks for a link found by a Google search and written only when the result names the person in full and the company; not built. Decide before it is.
- (2026-11-23) Tavily is already a last resort (called only when Serper and Jina both failed); "only when the results are too few" is a different trigger and was not built.
- (2026-11-23) The fixed search "funding_round" was dropped as overlapping "raises" and "funding": if the gate loses a Tier 1 round because of it, put it back.
- (2026-11-24) Lendo, Series B $28M: the round now rests on einpresswire.com (paid distribution) and the acceptance check `no_paid_distribution` rejects it; the same event is on lendo.sa's own press release (`/en/press-releases/lendo-secures-28m-in-series-b-funding-led-by-sanabil-investments-gears-up-for-ipo`). When a round has several sources, prefer the company's own site over a paid-distribution page. Not built; maintenance window, with the gate.
- (2026-11-24) The old round values that read a figure in another currency as dollars (Weezy's £1M written as $1M) are wrong data in baselines 5–8; look for others when the baselines are rebuilt.

- (2026-11-24, owner) Mergers in the acquisition read: "Equativ and Sharethrough merge / operate under one brand" is not "acquired", so a purchase announced in that form is not found (Sharethrough: the 2025 merger articles are what the search returns now; the reviewed purchase, Equativ 2024-06-13, is kept in the database and is out of the acquired check with the note "search results unstable"). A merger rule is a new rule: only with the owner's approval, and only after examples from the logs.
- (2026-11-24, owner) Acquired values: every acquired value of a batch goes into the targeted audit sample (lib/enrichment/audit.ts). Three wrong purchases reached batch 9 (Aperio: another company of the same name; Phenom: the buyer, not the acquired; Rubicon Carbon: carbon credits bought, not the company). A stricter acceptance for acquisitions (the quote shows that OUR company, in the right direction, was bought) waits for the owner's approval after examples.
- (2026-11-24, owner) Domain-identity check: a domain that belongs to another company (Aperio: the database had aperio.com, the domain of Aperio Technologies, the digital pathology company Leica bought; our Aperio is aperio.ai) or that redirects to or describes another company → the company is flagged and not enriched. Today the name decides the site, and a wrong site makes every value of the company that of another one. Needs the owner's approval of the rule and examples from the logs before any code.
- (2026-11-24, owner) APERIO Systems (aperio.ai) has no field_provenance rows (0 rows) although its row is filled. Count (2026-11-24, SQL on startups): 13,400 companies, 12,728 with no field_provenance row (they were never enriched by v2), 11 enriched by v2 (enriched_v2_at set) with no provenance row. The 11 are the ones to look at; not fixed here.
- (2026-11-24, owner) Identity: when a list description (row.description) contradicts the company's own site, the site decides and the company is flagged identity_mismatch in the report; the list row of Aperio (aperio.com, digital pathology) carried the description of another company (an industrial one). First the free count of such rows in batches 8 and 9 (scripts/description_conflicts.ts).
- (2026-11-24, owner) Domain-identity check, examples from batch 8 (identity log of the gate): Xterio — the domain on file, xterio.foundation, shows gambling spam ("Bandar Mpo Slot 4D … Judi Mpo 2026"), a hijacked or wrong domain; Lendbox — lendbox.in returned a Cloudflare 403 page ("Attention Required!"), so the text read as the site is no text of the company. Also: a word overlap between the search profile and the site's text flags the language of the site (Polish, Chinese, Japanese, Swedish, Portuguese), not another company: no verdict when the site's English share is under 0.15 or the page is an error / block page (approved in principle, not coded).
- (2026-11-24, owner) A press release published as a PDF on the buyer's own site is not read (Qnami: qdusa.com/siteDocs/news/2026_05_28_QD_Qnami_Press_Release.pdf, "Quantum Design closes acquisition of Qnami", was dropped as "the headline is cut off and the page does not give the whole of it"; the old code did not find it either). The first announcement of a purchase is often that PDF. Reading a PDF of the buyer's or the company's own site as a news source is a new capability: owner's approval first.
- (2026-11-24, owner) Qnami: the database keeps exit_date 2026-06-03; the acquired check approves 2026-06-04 as a known one-day difference. The first announcement may be 2026-05-28 (Quantum Design's press release, a PDF on qdusa.com, whose name carries the date; the date is not verified in its text and the PDF is not read): "a press release as a PDF on the buyer's site is not read (Qnami 2026-05-28)".

## Added 2026-11-27 (maintenance window; owner's decision)
- (2026-11-27, owner) Founding year, which sources count: the official announcement of a buyer (newsroom.ibm.com on IBM's purchase of Polar Security) and trade press (wealthmanagement.com on BridgeFT) are on no allowed list, so a founding year that stands on them is dropped ("its source is not on the allowed list"). Decide, in a maintenance window, whether a buyer's own newsroom and trade press are allowed sources for a founding year (as press is for a round). Not changed now.
- (2026-11-27) Founding year dropped in the 100-company dry run (78 companies, 25 dropped): 17 for the source (mostly directories and aggregators — rightly), 7 "its sentence is not about the company" (4 listing pages, rightly; Pergamin and SemiQon and Coatsink looked right), 1 disagreement (Asceneuron). Two narrow patterns were added (an article's "Founded in YYYY by …" when its address or title names the company; the company's own "We started operations in YYYY"). SemiQon's own sentence stood on a cdn.prod.website-files.com file, which is not recognised as the company's own site: a file host of the site's builder.
- (2026-11-27) The translation of pages: 338 calls in the dry run (10% of the model cost), 195 with a thinking block; a page in a language folder (/fr/, /jp/) beside its English version is no longer translated, the limit is 4 pages, and the request writes no thinking. The recordings of translations change with it (the request has a new field): a replay or a gate misses them once.
- (2026-11-27) Haiku 5.5 bills a prompt over 100K tokens at five times the price: 30 calls over 100K were 41% of the model cost of the dry run (12 profile calls $0.88 of $1.57). The shared prompt of the profile, funding and market calls is the one to keep under 100K; see scripts/prefix_cap_check.ts (read only) before any cut.

## Added 2026-12-02 (owner's decision)
- (2026-12-02, owner) Before the pilot: purchases with no provenance (Aperio, Dietly, Humi, Kashat, LionDesk, Medipass, Mindbody, Netcash, Outvest, Sikhona, Six Degrees, UltraVox) are verified by hand or hidden through value_holds (option A: a table plus an app change). Decision then. Now: the list is kept in acquired_verification.csv (scripts/verify_acquired_live.ts), no change in the database.
- (2026-12-02, owner, code is frozen) From the batch-10 purchases: (1) a purchase date taken from another page of the same site (Fabrix: the stealth-exit date 2025-09-16 instead of Silverfort's 2026-04-28); (2) "Announces Intent" inside the buyer's name (Evotix: "SAI360 Announces Intent"); (3) a sale of part of the business ("acquires six locations") is not the purchase of the company (Kindbody / Ivy Fertility: rejected); (4) a buyer's own site classed as an outlet (thunderfulgroup.com); (5) a round with two sources: prefer the quote that states the type (Legit Security Series B, Insightec Series E came out Unknown). Also held: Hokodo (closed): no source for the date.
- (2026-12-02, owner) Batch-10 wet write: (1) the 5-minute company cap stopped Otter.ai after its round was written and the retry wrote it again (two identical Seed $3M rows; one removed under run 46cc7e65): a retry must not write what the first try wrote (check the database before the insert). (2) The locked list compared the raw report text, not the text after the report's rules; fixed. (3) `write_candidates` reads all of pilot_report_dry.csv (it would store Kindbody's and Hokodo's rejected purchases as candidates): to be limited to the locked list. (4) The batch joined the regression gate (baseline/batch_10.json) in the same run that was not gated.
- (2026-12-02, owner) Non-equity funding is its own kind, not a round of type Unknown: Otter.ai's $320M of 2026-10 (General Catalyst) is non-dilutive money from the Customer Value Fund (techstartups, 2026-10-21), not an equity round; and a "Growth $320M 2020-01" for Otter.ai is wrong (no such round). A funding type (non-equity / debt) apart from round_type, and a round whose date ends in -01 with no day in its quote is written "month only" (or not at all).
- (2026-12-02, owner) Rounds approved in the batch-10 preview and not created by the write (the dry reports of the same data no longer make them): Asceneuron Series A $30.6M, Candi Solar $24M, Lukka Series E $110M, Marstone Series B $8M, Pergamin Seed $0.8M and Unknown $3M, Peanut Unknown $5M. They go to batch 11; cause not found (the preview made them, the write did not).
- (2026-12-02, owner) Round dates: Candi Solar Seed and Series A $9M both 2018-01-01 (two rounds with the same amount and date); 2024-01-01 on Legit Security Series B $40M (announced 2023-09-20), Heron Data, Kindbody: a year-only import date. Whole-table scan: scripts/scan_round_dates.ts (WHOLE=1).
