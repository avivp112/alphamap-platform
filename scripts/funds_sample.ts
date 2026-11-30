#!/usr/bin/env node
/**
 * scripts/funds_sample.ts — the sample the owner judges before anything is written (gate → one dry run → SAMPLE → write). Read-only, no network, no key.
 *   RUN=tier1c npx tsx scripts/funds_sample.ts
 * A fixed (hash-ordered, so repeatable) sample of ~60 rows of the dry run: per field, accepted rows with the quote, and rejected rows with the reason (to find false rejections).
 * Writes cache/funds_runs/<RUN>/sample_for_review.csv (columns verdict, note to fill) and prints the same rows, short.
 * Verdicts: ok · wrong · unsure. For a rejected row: "ok" = the rejection is right, "wrong" = it should have been accepted.
 */
import { readFileSync, writeFileSync } from "fs";
const run = process.env.RUN ?? "tier1c", dir = `cache/funds_runs/${run}`;
const parse = (t: string): Record<string, string>[] => { const out: string[][] = []; let row: string[] = [], f = "", q = false; t = t.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; } else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); }
  const [h, ...b] = out; return b.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); };
const hash = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v), cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s).replace(/\s+/g, " ");

const rows = parse(readFileSync(`${dir}/firms_report_dry.csv`, "utf8"));
const sen = (r: Record<string, string>) => (/seniority=([a-z_]+)/.exec(r.extra) ?? [])[1] ?? "";
// [label, filter, how many]; the spread over firms comes from the hash order
const plan: Array<[string, (r: Record<string, string>) => boolean, number]> = [
  ["description", (r) => r.status === "accepted" && r.field === "description", 4], ["thesis", (r) => r.status === "accepted" && r.field === "thesis", 3],
  ["headquarters", (r) => r.status === "accepted" && r.field === "headquarters", 5], ["aum", (r) => r.status === "accepted" && r.field === "aum", 3],
  ["founded_year", (r) => r.status === "accepted" && r.field === "founded_year", 3], ["stages", (r) => r.status === "accepted" && r.field === "stages", 3],
  ["sectors", (r) => r.status === "accepted" && r.field === "sectors", 3], ["geographies", (r) => r.status === "accepted" && r.field === "geographies", 2],
  ["contact", (r) => r.status === "accepted" && /^(general_contact|contact_page|accepts_pitches)$/.test(r.field), 3],
  ["thesis (the platform's points, each with the firm's quote)", (r) => r.status === "accepted" && r.field === "thesis_point", 12], ["offices", (r) => r.status === "accepted" && r.field === "office", 8],
  ["people: senior", (r) => r.status === "accepted" && r.field === "partner" && sen(r) === "senior_investor", 8], ["people: other", (r) => r.status === "accepted" && r.field === "partner" && sen(r) === "other", 4],
  ["people: unknown", (r) => r.status === "accepted" && r.field === "partner" && sen(r) === "unknown", 4], ["portfolio", (r) => r.status === "accepted" && r.field === "portfolio", 6],
  ["REJECTED (any field)", (r) => r.status === "rejected" && r.field !== "partner" && !/^(implausible_year|no_address)$/.test(r.reason), 14],
];
const picked: Array<{ label: string; r: Record<string, string> }> = [], used = new Set<string>();
for (const [label, f, n] of plan) { const pool = rows.filter(f).sort((a, b) => hash(a.id) - hash(b.id)); const firms = new Set<string>(); let k = 0;
  for (const r of pool) { if (k >= n) break; if (firms.has(r.firm) && pool.length > n * 2) continue; if (used.has(r.id)) continue; firms.add(r.firm); used.add(r.id); picked.push({ label, r }); k++; } }
const head = "group,id,firm,field,status,value,reason,quote,source_url,seniority,verdict,note";
const out = picked.map(({ label, r }) => [label, r.id, r.firm, r.field, r.status, r.value, r.reason, r.quote, r.source_url, sen(r), "", ""].map(q).join(","));
writeFileSync(`${dir}/sample_for_review.csv`, "﻿" + [head, ...out].join("\n") + "\n");
let last = ""; for (const { label, r } of picked) { if (label !== last) { console.log(`\n== ${label}`); last = label; }
  console.log(`${r.id} | ${r.firm} | ${r.field}${r.status === "rejected" ? " ✗ " + r.reason : ""} | ${cut(r.value, 90)} | “${cut(r.quote, 110)}” | ${r.source_url.replace(/^https?:\/\/(www\.)?/, "")}${sen(r) ? " | " + sen(r) : ""}`); }
console.log(`\n${picked.length} rows → ${dir}/sample_for_review.csv (fill verdict: ok / wrong / unsure; for a rejected row "ok" = the rejection is right)`);
