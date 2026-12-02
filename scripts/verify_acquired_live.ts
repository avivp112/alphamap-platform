#!/usr/bin/env node
/**
 * scripts/verify_acquired_live.ts — the purchases in the database that have no provenance row: is each found again, live? (owner, 2026-12-02). READS the database; nothing is written without APPROVED_BY=aviv and APPLY=1.
 *   1 (default)      the list: every company with an acquired_by and no field_provenance row for acquired_by / status / exit_date, and the plan. Nothing is run, nothing costs.
 *   2 GO=1           a live pass of those companies on a clean slate (the database's own values left out, as the gate does it: REGRESSION=1, REPLAY=0 — the live web and the model; a dry pass, nothing is written to the
 *                    database), cost cap MAX_COST (required). Each is compared with the database: identical (buyer and date) · same buyer, another date · another buyer · not found · not run (the 5-minute cap, an error).
 *                    The result is written to acquired_verification.csv. Nothing is written to the database.
 *   3 APPLY=1 APPROVED_BY=aviv DRY_RUN=false   for the IDENTICAL ones only: a field_provenance row for acquired_by, status and exit_date with the source and the quote the pass found (the values in startups are not touched).
 *                    What is not identical is not given a provenance: it is listed as HELD for the owner — where a hold is recorded is the owner's decision (field_status is a table of fields, not of values).
 *   MAX_COST=1 GO=1 npx tsx scripts/verify_acquired_live.ts
 */
import { createClient } from "@supabase/supabase-js";
import { spawnSync } from "child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { parseCsv } from "../lib/enrichment/acceptance.ts";
import { buyerKey } from "../lib/enrichment/acquisition.ts";
import { computeFieldConfidence } from "../lib/enrichment/confidence.ts";
const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required."); process.exit(2); }
const db = createClient(url, key, { auth: { persistSession: false } });
type Row = { id: string; name: string; website: string | null; status: string | null; acquired_by: string | null; exit_date: string | null };
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
(async () => {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("startups").select("id, name, website, status, acquired_by, exit_date").not("acquired_by", "is", null).order("name").range(from, from + 999);
    if (error) { console.error(error.message); process.exit(1); }
    rows.push(...((data ?? []) as Row[])); if ((data ?? []).length < 1000) break;
  }
  const have = new Set<string>();
  for (let i = 0; i < rows.length; i += 100) {
    const { data } = await db.from("field_provenance").select("startup_id").in("startup_id", rows.slice(i, i + 100).map((r) => r.id)).in("field", ["acquired_by", "status", "exit_date"]);
    for (const p of (data ?? []) as Array<{ startup_id: string }>) have.add(p.startup_id);
  }
  const only = (process.env.COMPANIES ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  const todo = rows.filter((r) => !have.has(r.id) && (!only.length || only.includes(r.name.toLowerCase())));
  console.log(`${rows.length} companies have an acquired_by; ${todo.length} have no provenance row for it:`);
  for (const r of todo) console.log(`  • ${r.name} — ${r.acquired_by} (${r.exit_date ?? "undated"}) · ${r.website ?? "no website"}`);
  const cap = Number(process.env.MAX_COST ?? 0);
  console.log(`\nplan: a live clean-slate pass of these ${todo.length} companies, model cost up to about $${(todo.length * 0.012).toFixed(2)} (cap MAX_COST=${cap || "(not set: required to run)"}), the searches about $${(todo.length * 0.03).toFixed(2)}; nothing is written to the database.`);
  if (process.env.GO !== "1") { console.log("\nlisted only. MAX_COST=1 GO=1 runs the live pass."); return; }
  if (!cap) { console.error("⛔  MAX_COST=<dollars> is required to run."); process.exit(2); }
  const dir = "regression/out/acquired_verify";
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const env = { ...process.env, PILOT: "true", DRY_RUN: "true", REGRESSION: "1", REGRESSION_DIR: dir, REPLAY: "0", KNOWN_SOURCES: "off", ALL_FIELDS: "true", SITEMAP: "on", BATCH_NO: "0", CONCURRENCY: "4", PILOT_MAX_COMPANIES: String(todo.length), ONLY: todo.map((r) => r.id).join(","), PILOT_REPORT: `${dir}/pilot_report.csv`, GIT_CHECK: "off", PREFLIGHT: "off", MAX_COST: String(cap), V2_COMPONENTS: process.env.V2_COMPONENTS ?? "linkedin_links=off" };
  const child = spawnSync("bash", ["-o", "pipefail", "-c", `npx tsx scripts/bulk_enrich_v2.ts 2>&1 | tee ${dir}/run.log | (grep --line-buffered -E '^(📍|⛔|💸|⏱️)' || true)`], { stdio: "inherit", env, maxBuffer: 1 << 29 });
  if ((child.status !== 0 && child.status !== 3) || !existsSync(`${dir}/pilot_report.csv`)) { console.error(`the live pass failed (exit ${child.status}); see ${dir}/run.log`); process.exit(1); }
  const [h, ...b] = parseCsv(readFileSync(`${dir}/pilot_report.csv`, "utf8").replace(/^﻿/, ""));
  const ix = (c: string) => h.indexOf(c);
  const found = new Map<string, { after: string; source: string; quote: string }>();
  for (const r of b) if (r[ix("field")] === "acquired" && /^status = (?:acquired|majority_acquired)/.test(r[ix("after")] ?? "")) found.set(r[ix("company_id")], { after: r[ix("after")], source: r[ix("source_url")] ?? "", quote: r[ix("quote")] ?? "" });
  const notRun = new Map<string, string>();
  if (existsSync(`${dir}/not_enriched.csv`)) { const [nh, ...nb] = parseCsv(readFileSync(`${dir}/not_enriched.csv`, "utf8").replace(/^﻿/, "")); for (const r of nb) notRun.set(r[nh.indexOf("company")] ?? "", `${r[nh.indexOf("why")] ?? ""}`); }
  const out: Array<Record<string, string>> = [];
  console.log("\nresult, per company:");
  for (const r of todo) {
    const f = found.get(r.id), m = f?.after.match(/Acquired by (.+?) \(([^)]*)\)\s*$/);
    let verdict: string;
    if (!f || !m) verdict = notRun.has(r.name) ? `NOT RUN (${notRun.get(r.name)})` : "not found";
    else if (buyerKey(m[1]) !== buyerKey(r.acquired_by ?? "")) verdict = `another buyer: ${m[1]} (${m[2]})`;
    else if ((r.exit_date ?? "") === m[2]) verdict = "IDENTICAL";
    else verdict = `same buyer, another date: ${m[2]}${r.exit_date && /^\d{4}/.test(m[2]) ? ` (${Math.round(days(m[2], r.exit_date))} days)` : ""}`;
    console.log(`  ${verdict.startsWith("IDENTICAL") ? "✓" : "✗"} ${r.name}: on file ${r.acquired_by} (${r.exit_date ?? "undated"}) → ${verdict}${f ? `\n       ${f.source}\n       "${f.quote.slice(0, 140)}"` : ""}`);
    out.push({ company: r.name, id: r.id, on_file: `${r.acquired_by} ${r.exit_date ?? ""}`, verdict, source: f?.source ?? "", quote: f?.quote ?? "" });
  }
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  writeFileSync("acquired_verification.csv", "﻿" + ["company,id,on_file,verdict,source,quote", ...out.map((o) => ["company", "id", "on_file", "verdict", "source", "quote"].map((c) => q(o[c])).join(","))].join("\r\n") + "\r\n");
  console.log(`\n${out.filter((o) => o.verdict === "IDENTICAL").length} identical, ${out.length - out.filter((o) => o.verdict === "IDENTICAL").length} to hold — acquired_verification.csv. Nothing was written to the database.`);
  if (process.env.APPLY !== "1") return;
  if (process.env.APPROVED_BY !== "aviv" || process.env.DRY_RUN !== "false") { console.log("APPLY=1 needs APPROVED_BY=aviv DRY_RUN=false: nothing written."); return; }
  const ok = out.filter((o) => o.verdict === "IDENTICAL" && o.source && o.quote);
  const { data: run, error } = await db.from("enrichment_runs").insert({ pipeline: "v2", run_kind: "on_demand", dry_run: false, thresholds: { MODE: "verify_acquired_live", changes: ok.length } }).select("run_id").single();
  if (error || !run) { console.error(`could not register the run (${error?.message}) — nothing written`); process.exit(1); }
  const runId = (run as { run_id: string }).run_id;
  for (const o of ok) {
    const r = todo.find((x) => x.id === o.id)!;
    for (const [field, value] of [["acquired_by", r.acquired_by], ["status", r.status], ["exit_date", r.exit_date]] as Array<[string, string | null]>) {
      if (!value) continue;
      const pv = await db.from("field_provenance").insert({ startup_id: r.id, field, value, source_url: o.source, source_type: "news", confidence: computeFieldConfidence([{ source_type: "news" }]), run_id: runId, evidence_quote: o.quote });
      if (pv.error) console.log(`  ⚠️  ${r.name} ${field}: ${pv.error.message}`);
    }
    console.log(`  ✔ ${r.name}: provenance for acquired_by / status / exit_date`);
  }
  console.log(`recorded under run ${runId} (undo: RUN_ID=${runId} DRY_RUN=false npx tsx scripts/undo_run.ts)`);
})();
