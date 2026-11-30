# Funds pipeline — what is reused from v2, what is new (from reading the code, 2026-11-28)

Read on `origin/claude/alphamap-project-setup-wocluk` (99 commits ahead of `main`). Exports and sizes below are from that branch.

## Principle: do not touch v2 files
Funds code lives in `lib/funds/` and **imports** v2's pure modules. No v2 file is edited, so the "shared code must pass the regression gate on batches 5–7" rule is not triggered. Extracting a shared module is a later, optional clean-up — not a prerequisite.

## 1. Imported as they are (pure, keyed by text — no `startup_id`)
| Module | What funds use it for |
|---|---|
| `evidence.ts` — `quoteMatchesSource`, `valueAppearsInQuote`, `dateInSentence`, `datePrecision`, `quoteIsNotASentence` | verbatim-quote check for every firm / fund / investment value |
| `sourceTypes.ts` — the ranking manual > registry > company_site > press_release > news > aggregator > model_inferred | tier ranking: the firm's own site → registry → press |
| `sources.ts` — `buildLabeledSources`, `formatSourcesForPrompt`, `mergeDuplicateResults` | S1…Sn / W1…Wn labels the model cites |
| `translate.ts` — `translateItems`, `quotePair`, `markTranslatedQuote` | translate before verifying; `quote_original` / `quote_translated` |
| `recorder.ts` — `wrapAnthropic`, `installHttpRecorder`, `installFetchTimeout`, pacing | REPLAY and cost-free re-runs; per-site pace |
| `searchProviders.ts` — `serperSearch`, `serperNewsSearch`, provider state | search |
| `models.ts` — `callCostUsd`, `UsageMeter` | cost before and during a run |
| `domainResolve.ts`, `ownDomain.ts` — `resolveDomain`, `brandLabelMatches`, `finalHostOf` | `domain_unresolved` / `domain_repurposed` for a firm's website |
| `regressionGate.ts`, `acceptance.ts`, `batchProcess.ts` | gate, acceptance checks, one-dry-run process (values keyed `entity:field:value`) |
| `write.ts` — `decideScalarWrite`, `mergePeople`, `appendDatedFigures` | fill / overwrite / keep rules; partners merge |

## 2. Imported, but needs a funds wrapper
| Module | Why |
|---|---|
| `subject.ts` — `sentenceIsAboutCompany(sentence, name, {ownSite, aliases})` | good for a **single** entity (the firm's own facts). For "Led by X with participation from Y and Z" a new multi-entity role extractor is needed (rule 8) |
| `knownSources.ts`, `knownGaps.ts` | keyed by `company_id`; the field sets (`CARRIED_FIELDS`, `VOLATILE_FIELDS`) are company-specific constants → funds use their own store files and field sets |
| `sitemap.ts` — `parseSitemap`, `pickSitePages` | page scoring is tuned to company pages; funds need their own `pageScore` for team / about / portfolio / strategy / news |
| `sources.ts` — `classifySourceType(url, domain)` | does not know IAPD or pension-fund hosts; a funds `classifyFundSource` handles those, then falls back to it (no edit of the v2 host list) |

## 3. Hard-coded to startups — not reusable
`writeCompany.ts` (1,227 lines, 19 `startup_id` references), `collect.ts` (2,328 lines; company search queries), `runChanges.ts` (25), `batchProvenance.ts`, `baselineDb.ts`, `hints.ts`, `websiteValidation.ts`, `bulk_enrich_v2.ts` (1,167). Funds get their own writer and runner; the undo tools (`undo_run`, `undo_value`) need an entity-aware twin that reads `fund_provenance`.

## 4. New for funds (`lib/funds/`)
1. `fundSources.ts` — host classification (SEC / IAPD / pension funds / VC press).
2. `fundPages.ts` — team / about / strategy / portfolio / news page picker.
3. `investorGate.ts` — the 6 types + saved decisions (`investor_overrides.json`, like `techOverrides.ts`); out-of-scope entities listed for Aviv.
4. `extractFirm.ts` + `verifyFirm.ts` — forced-tool extraction `{value, source_id, evidence_quote}`, then the verification chain: translate → quote check → subject check.
5. `roles.ts` — per-investor role (lead / co-lead / participant / unknown) from round articles; one quote per investor.
6. `portfolio.ts` — portfolio page incl. logo-only pages (alt text, file name, link); active / exited only if the site separates them.
7. `writeFirm.ts` — dry / wet write to `fund_*` tables with `fund_provenance`; uses `decideScalarWrite`.
8. Stage 3: Form D / Form ADV collectors and the filing → firm link (`fund_filing_links`). Stage 5: pension-fund reports.
9. Stage 4: `metrics.ts` — computed metrics with n and coverage.
10. `scripts/funds_enrich.ts` — runner (`DRY_RUN`, `REPLAY`, preflight, sample files) and `eval/acceptance_funds_*.json`.

## 5. Order of work
1. (now) stage 0 on `names.csv` → who is in the rounds, candidate pairs, the manual-pass sheet.
2. (needs approval of the schema) stage 1–2 code: 3–7 above on **3 funds**, dry run only → measured cost per fund.
3. Pilot of 25: one dry run → sample → write (after the regression gate and acceptance checks pass, from a commit that is on the server).
4. Role verification on the last 12 months of rounds (605 rounds), then 12–24 months.
5. Metrics and the first benchmark view.

## 6. Branch
The funds code needs v2's files to import, so `claude/vc-funds` must contain them: either merge v2 into it, or wait until v2 reaches `main`. A merge request from `claude/vc-funds` into `main` would then carry v2's 99 commits — so the MR should target the v2 branch (or wait for v2 to merge first). Decision for Aviv.
