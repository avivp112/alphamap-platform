#!/usr/bin/env node
/**
 * scripts/funds_enrich.ts — fund enrichment, firm level (stage 2): DRY RUN ONLY. It reads each firm's own pages, extracts and verifies, and writes a report. It writes nothing to the
 * database: the write step comes after the sample is approved, the regression gate passed and Aviv says so (docs/process.md: gate → one dry run → sample → write).
 *
 *   ESTIMATE=1 INPUT=docs/vc_funds/stage0/tier1_input_verified.csv npx tsx scripts/funds_enrich.ts     # the cost, no network, no key
 *   GO=1 ONLY="Bessemer Venture Partners,Thrive Capital" INPUT=… npx tsx scripts/funds_enrich.ts       # a live dry run on two firms
 *   REPLAY=1 GO=1 INPUT=… npx tsx scripts/funds_enrich.ts                                              # the same run again from the recordings: no search, no pages, $0
 *
 * Env: ANTHROPIC_API_KEY · FUNDS_MODEL (default claude-haiku-5-5) · MAX_COST (default 2 USD: no new firm is started past it) · CONCURRENCY (default 2) · LIMIT · ONLY (names, comma-separated)
 *      LABEL (the run's folder name) · JINA_API_KEY / SERPER_API_KEY as for v2 (the page reader's fallbacks).
 * Output: cache/funds_runs/<LABEL>/{firms_report_dry.csv, pages_read.csv, summary.json}
 */
import Anthropic from "@anthropic-ai/sdk";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { wrapAnthropic, installHttpRecorder, installFetchTimeout, recorderSummary } from "../lib/enrichment/recorder.ts";
import { createSearchProviderState } from "../lib/enrichment/searchProviders.ts";
import { openSearchCache } from "../lib/enrichment/searchCache.ts";
import { translateItems } from "../lib/enrichment/translate.ts";
import { callCostUsd } from "../lib/enrichment/models.ts";
import { fetchFirmPages } from "../lib/funds/firmPages.ts";
import { extractFirm, extractFirmFocused, FIELD_GROUPS, type FirmInput } from "../lib/funds/firmExtract.ts";
import { runFirm, type FirmRun } from "../lib/funds/firmRun.ts";
import { reportRows, toCsv, estimateCostUsd, summarize } from "../lib/funds/firmReport.ts";
import { slugOf } from "../lib/funds/domain.ts";
import { kindOfPath } from "../lib/funds/firmPages.ts";

const E = (n: string, d = "") => process.env[n] ?? d;
const MODEL = E("FUNDS_MODEL", "claude-haiku-5-5"), MAX_COST = Number(E("MAX_COST", "2")), CONC = Math.max(1, Number(E("CONCURRENCY", "2")));
if (E("DRY_RUN", "true") === "false") { console.error("DRY_RUN=false is not built: this script only reads and reports. Writing starts after the sample is approved."); process.exit(2); }
const files = E("INPUT").split(",").map((x) => x.trim()).filter(Boolean); if (!files.length || !files.every((f) => existsSync(f))) { console.error("INPUT=<csv with a name column (canonical_name | name), a website column and optionally type> is required (several files: comma-separated; each must exist)."); process.exit(2); }

const parse = (t: string): string[][] => { const out: string[][] = []; let row: string[] = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; }
    else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); } return out; };
const lists = files.map((file) => { const [head, ...body] = parse(readFileSync(file, "utf8").replace(/^﻿/, "")); const col = (re: RegExp) => head.findIndex((h) => re.test(h.trim()));
  const ni = col(/^(canonical_name|name)$/), wi = (() => { const f = col(/^website_final$/); return f >= 0 ? f : col(/^website/); })(), ti = col(/^type/);
  if (ni < 0 || wi < 0) { console.error(`${file}: need a name column and a website column`); process.exit(2); }
  return body.map((r) => ({ name: r[ni].trim(), website: (r[wi] ?? "").trim(), given_type: ti >= 0 ? (r[ti] ?? "").trim() || undefined : undefined })); });
const FIELDS = E("FIELDS").split(",").map((x) => x.trim()).filter(Boolean);       // e.g. FIELDS=offices: ask the model only for these fields (a separate, cheaper run); without it ALL fields are asked, in focused calls
// ASK=people,thesis: ask only these groups, each in its own call (identity, people, offices, thesis, portfolio); without it all five. (Not called GROUPS: that is a bash variable and the assignment is ignored.)
const GROUP_NAMES = ["identity", "people", "offices", "thesis", "portfolio"], ASKED = E("ASK").split(",").map((x) => x.trim()).filter(Boolean);
if (ASKED.some((n) => !GROUP_NAMES.includes(n))) { console.error(`ASK has a name that is not a group: ${ASKED.join(",")} (groups: ${GROUP_NAMES.join(", ")})`); process.exit(2); }
const GROUPS = ASKED.map((n) => FIELD_GROUPS[GROUP_NAMES.indexOf(n)]);
const only = new Set(E("ONLY").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
let firms: FirmInput[] = lists.flat().filter((f) => f.name && f.website);
if (only.size) firms = firms.filter((f) => only.has(f.name.toLowerCase()));
// SKIP_DONE=batch3: leave out the firms that run already has in its report (continue a run that stopped at MAX_COST without paying for them again)
if (E("SKIP_DONE")) { const f = `cache/funds_runs/${E("SKIP_DONE")}/firms_report_dry.csv`; if (!existsSync(f)) { console.error(`SKIP_DONE: no ${f}`); process.exit(2); }
  const done = new Set(parse(readFileSync(f, "utf8").replace(/^﻿/, "")).slice(1).map((r) => r[1]?.trim().toLowerCase())); const before = firms.length; firms = firms.filter((x) => !done.has(x.name.toLowerCase()));
  console.log(`SKIP_DONE=${E("SKIP_DONE")}: ${before - firms.length} firm(s) already in that run are left out, ${firms.length} to do`); }
if (E("LIMIT")) firms = firms.slice(0, Number(E("LIMIT")));
if (!firms.length) { console.error("no firm to run (check INPUT / ONLY / LIMIT)"); process.exit(2); }

const est = estimateCostUsd(firms.length, MODEL, FIELDS.length ? 60_000 : 190_000, 2_200, FIELDS.length ? 1 : (GROUPS.length || FIELD_GROUPS.length))   // calibrated on the tier-2 run: $0.028 a firm;
console.log(`${firms.length} firm(s) · model ${MODEL} · estimate ≈ $${est.total.toFixed(est.total < 0.1 ? 3 : 2)} ($${est.perFirm.toFixed(4)} a firm, calibrated on measured runs; page reading is free (Jina), no search is used) · MAX_COST $${MAX_COST}`);
if (E("ESTIMATE") === "1") process.exit(0);
if (E("GO") !== "1") { console.log("Nothing run. Add GO=1 to spend (or REPLAY=1 GO=1 to re-run from the recordings)."); process.exit(0); }
if (!process.env.ANTHROPIC_API_KEY && !E("REPLAY")) { console.error("ANTHROPIC_API_KEY is not set."); process.exit(2); }

(async () => {
  installFetchTimeout(); installHttpRecorder();
  const client = wrapAnthropic(new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: Number(E("MODEL_TIMEOUT_MS", "120000")), maxRetries: 2 }));
  // The key is checked ONCE, before any page is read: a wrong key must not walk through the whole list (a 1-token call, a fraction of a cent).
  if (!E("REPLAY")) {
    try { await client.messages.create({ model: MODEL, max_tokens: 1, messages: [{ role: "user", content: "ok" }] }); }
    catch (e) {
      const m = String((e as Error).message ?? e);
      console.error(`\n⛔ The model call failed before any firm was read: ${m.slice(0, 200)}`);
      console.error(/401|authentication|x-api-key/i.test(m) ? "ANTHROPIC_API_KEY is rejected (revoked, rotated or mistyped). Fix it in keys.sh, run source ~/start.sh again and retry. Nothing was spent." : "Check the model name (FUNDS_MODEL) and the account's credit.");
      process.exit(3);
    }
  }
  const label = E("LABEL", `run_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}`);
  const dir = `cache/funds_runs/${label}`; mkdirSync(dir, { recursive: true });
  const runs: FirmRun[] = new Array(firms.length); let next = 0, cost = 0, stopped = false;
  const worker = async () => { for (;;) {
    const i = next++; if (i >= firms.length) return;
    if (cost > MAX_COST) { stopped = true; return; }
    const firm = firms[i]; console.log(`── ${firm.name} (${firm.website})`);
    const state = createSearchProviderState(); state.cache = openSearchCache(`funds_${slugOf(firm.name)}`);
    try {
      runs[i] = await runFirm(firm, {
        fetchPages: (w) => fetchFirmPages(w, state),
        // a list of company names is not a text to translate, and neither is a thin page
        translate: (s) => translateItems(s.filter((x) => kindOfPath(x.url) !== "portfolio" && x.content.split(/\s+/).length > 80) as never, client, MODEL, 4, console.log),
        extract: (f, s) => (FIELDS.length ? extractFirm(client, MODEL, f, s, FIELDS) : extractFirmFocused(client, MODEL, f, s, GROUPS)),   // no FIELDS: every field, in focused calls (one per group)
      });
      if (runs[i].usage) cost += callCostUsd(MODEL, runs[i].usage!);
      const r = runs[i]; console.log(`   pages ${r.pages.length} · accepted ${r.result?.accepted.length ?? 0} · partners ${r.result?.partners.length ?? 0} · portfolio ${r.result?.portfolio.length ?? 0} · dropped ${r.result?.dropped.length ?? 0} · $${cost.toFixed(3)} so far${r.notEnriched ? " · NOT ENRICHED: " + r.notEnriched : ""}`);
    } catch (e) { runs[i] = { firm, pages: [], sources: [], result: null, usage: null, notEnriched: `error: ${(e as Error).message}` }; console.log(`   💥 ${(e as Error).message}`); }
  } };
  await Promise.all(Array.from({ length: CONC }, worker));
  const done = runs.filter(Boolean);
  writeFileSync(`${dir}/firms_report_dry.csv`, toCsv(reportRows(done) as never));
  writeFileSync(`${dir}/pages_read.csv`, toCsv(done.flatMap((r) => r.pages.map((p) => ({ firm: r.firm.name, ...p }))) as never));
  const summary = { ...summarize(done, cost), model: MODEL, not_started_because_of_MAX_COST: stopped ? firms.length - done.length : 0, recorder: recorderSummary() };
  writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 1));
  console.log(`\n${JSON.stringify({ ...summary, recorder: undefined }, null, 1)}\n→ ${dir}/ (firms_report_dry.csv is the file to sample; nothing was written to the database)`);
})();
