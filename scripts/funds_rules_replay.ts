#!/usr/bin/env node
/**
 * scripts/funds_rules_replay.ts — the CURRENT rules applied to a dry run that already exists: no model, no network, no key, no cost, nothing written to the database.
 *   RUN=tier1e npx tsx scripts/funds_rules_replay.ts     → cache/funds_runs/tier1e_rules/{firms_report_dry.csv, changes.csv}
 * What the new rules change is listed (changes.csv, and printed); what they cannot decide from a value and its quote (more offices than the model listed) is asked in a separate run (FIELDS=offices).
 */
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { reapplyRules, type Row } from "../lib/funds/reapply.ts";
import { existsSync } from "fs";

const run = process.env.RUN ?? "tier1e", src = `cache/funds_runs/${run}/firms_report_dry.csv`, dir = `cache/funds_runs/${run}_rules`;
const parse = (t: string): Row[] => { const out: string[][] = []; let row: string[] = [], f = "", q = false; t = t.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; } else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); }
  const [h, ...b] = out; return b.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); };
const q = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCsv = (rows: Array<Record<string, unknown>>) => rows.length ? "﻿" + [Object.keys(rows[0]).join(","), ...rows.map((r) => Object.values(r).map(q).join(","))].join("\n") + "\n" : "";

// Aviv's kind of firm per firm (INPUT=the csv with a name and a type column), for the description
const types = new Map<string, string>(); if (process.env.INPUT && existsSync(process.env.INPUT)) { for (const r of parse(readFileSync(process.env.INPUT, "utf8"))) { const n = r.canonical_name || r.name, t = (r.type || "").trim().toLowerCase(); if (n && t) types.set(n.toLowerCase(), t); } }
const { rows, changes } = reapplyRules(parse(readFileSync(src, "utf8")), types);
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/firms_report_dry.csv`, toCsv(rows)); writeFileSync(`${dir}/changes.csv`, toCsv(changes as never));
const by = new Map<string, number>(); for (const c of changes) by.set(c.change.replace(/seniority .*→/, "seniority →"), (by.get(c.change.replace(/seniority .*→/, "seniority →")) ?? 0) + 1);
console.log(`${run}: ${changes.length} change(s) by the current rules, nothing else touched`); for (const [k, v] of by) console.log(`  ${v} × ${k}`);
const sc = rows.filter((r) => r.field === "senior_investors"); console.log(`\nsenior investors per firm (a number, or "unknown" when >30% of the people have no known role):`);
for (const r of sc) console.log(`  ${r.firm}: ${r.value}   (${r.extra.split(";").slice(0, 3).join(";").trim()})`);
const ds = rows.filter((r) => r.field === "description" && r.status === "computed"); console.log(`\ndescriptions built by the platform: ${ds.length} of ${new Set(rows.map((r) => r.firm)).size} firms`); for (const r of ds.slice(0, 40)) console.log(`  ${r.value}`);
const off = rows.filter((r) => r.field === "office" && r.status === "accepted"); console.log(`\noffices now: ${off.length} (from addresses the model had given as headquarters); the full list per firm needs the separate run FIELDS=offices`);
console.log(`→ ${dir}/ (nothing was written to the database)`);
