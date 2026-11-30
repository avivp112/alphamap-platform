#!/usr/bin/env node
/**
 * scripts/funds_report_analyze.ts — reads a finished dry run and prints the numbers needed to judge it (read-only, no network, no key):
 *   RUN=tier1 npx tsx scripts/funds_report_analyze.ts           → cache/funds_runs/tier1/{firms_report_dry.csv,pages_read.csv}
 * Prints: pages read per firm · rejection reasons per field with 3 examples · 20 partners with title, quote and source · portfolio status mix · flags by kind · firms not enriched and why.
 */
import { readFileSync, existsSync } from "fs";
const dir = `cache/funds_runs/${process.env.RUN ?? "tier1"}`;
const parse = (t: string): Record<string, string>[] => { const out: string[][] = []; let row: string[] = [], f = "", q = false; t = t.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; } else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); }
  const [h, ...b] = out; return b.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); };
const rows = parse(readFileSync(`${dir}/firms_report_dry.csv`, "utf8"));
const pages = existsSync(`${dir}/pages_read.csv`) ? parse(readFileSync(`${dir}/pages_read.csv`, "utf8")) : [];
const cut = (s: string, n = 110) => (s.length > n ? s.slice(0, n - 1) + "…" : s).replace(/\s+/g, " ");

// 0. coverage per firm — totals hide a firm with nothing (a sum of 335 people can come from 23 firms): a page of a kind was read but its data is missing
console.log("== 0. coverage per firm: a page of a kind was read, but nothing was taken from it");
{ const kinds = new Map<string, Set<string>>(); for (const p of pages) kinds.set(p.firm, (kinds.get(p.firm) ?? new Set()).add(p.kind));
  const cnt = (firm: string, field: string) => rows.filter((r) => r.firm === firm && r.field === field && r.status === "accepted").length;
  const firms = [...new Set(rows.map((r) => r.firm))], gaps: string[] = [];
  for (const f of firms) { const k = kinds.get(f) ?? new Set<string>(); const g: string[] = [];
    if (k.has("team") && cnt(f, "partner") === 0 && !process.env.FIELDS_NO_PEOPLE) g.push("team page read, 0 people");
    if (k.has("portfolio") && cnt(f, "portfolio") === 0 && !process.env.FIELDS_NO_PORTFOLIO) g.push("portfolio page read, 0 companies");
    if ((k.has("contact") || k.has("about")) && cnt(f, "office") + cnt(f, "headquarters") === 0 && process.env.EXPECT_OFFICES) g.push("contact/about page read, no office");
    if (g.length) gaps.push(`${f}: ${g.join("; ")}`); }
  console.log(gaps.length ? gaps.join("\n") : "none"); console.log(`   ${gaps.length} of ${firms.length} firms have a gap (EXPECT_OFFICES=1 adds offices; FIELDS_NO_PEOPLE=1 / FIELDS_NO_PORTFOLIO=1 for a run that did not ask for them)`); }

console.log("\n== 1. pages read per firm (kinds)");
const byFirm = new Map<string, string[]>(); for (const p of pages) byFirm.set(p.firm, [...(byFirm.get(p.firm) ?? []), p.kind]);
for (const [f, k] of byFirm) console.log(`${f}: ${k.length} · ${[...new Set(k)].join(",")}`);
const counts = [...byFirm.values()].map((k) => k.length); if (counts.length) console.log(`   median ${[...counts].sort((a, b) => a - b)[Math.floor(counts.length / 2)]} pages, firms with ≤2 pages: ${counts.filter((c) => c <= 2).length}`);

console.log("\n== 2. rejections: field · reason · count · 3 examples (firm: value)");
const rej = new Map<string, Record<string, string>[]>(); for (const r of rows.filter((r) => r.status === "rejected")) rej.set(`${r.field} · ${r.reason}`, [...(rej.get(`${r.field} · ${r.reason}`) ?? []), r]);
for (const [k, v] of [...rej].sort((a, b) => b[1].length - a[1].length)) console.log(`${k} · ${v.length}\n   ${v.slice(0, 3).map((r) => `${r.firm}: ${cut(r.value, 50)}`).join("  |  ")}`);

console.log("\n== 3. 20 accepted people spread over firms (name — title as written · quote · source · role class / seniority)");
const partners = rows.filter((r) => r.field === "partner" && r.status === "accepted"), step = Math.max(1, Math.floor(partners.length / 20));
for (let i = 0; i < partners.length && i < step * 20; i += step) { const r = partners[i]; console.log(`${r.id} ${r.firm}: ${cut(r.value, 70)} · "${cut(r.quote, 60)}" · ${r.source_url} · ${r.role_class}/${r.extra}`); }
const cls = new Map<string, number>(); for (const r of partners) { const k = (/seniority=([a-z_]+)/.exec(r.extra) ?? [])[1] ?? "?"; cls.set(k, (cls.get(k) ?? 0) + 1); } console.log(`   senior investors (by seniority): ${[...cls].map(([k, v]) => `${k} ${v}`).join(", ")}`);

const fields = new Map<string, number>(); for (const r of partners.filter((r) => /seniority=senior_investor/.test(r.extra))) { const m = /\bpartner\b[,\s&/-]+(.{2,40})$/i.exec(r.value.split(" — ")[1] ?? ""); if (m) fields.set(m[1].trim().toLowerCase(), (fields.get(m[1].trim().toLowerCase()) ?? 0) + 1); }
console.log(`   senior investors titled "Partner, <field>" (check the field is investing): ${[...fields].map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`);
console.log("\n== 4. portfolio status mix");
const st = new Map<string, number>(); for (const r of rows.filter((r) => r.field === "portfolio" && r.status === "accepted")) { const s = (/status=([^;]+)/.exec(r.extra) ?? [])[1] ?? "?"; st.set(s, (st.get(s) ?? 0) + 1); }
console.log([...st].map(([k, v]) => `${k} ${v}`).join(", "));

console.log("\n== 5. flags by kind");
const fl = new Map<string, number>(); for (const r of rows.filter((r) => r.status === "flag")) { const k = r.reason.split(":")[0].slice(0, 80); fl.set(k, (fl.get(k) ?? 0) + 1); }
for (const [k, v] of [...fl].sort((a, b) => b[1] - a[1])) console.log(`${v} × ${k}`);

console.log("\n== 5b. the rare flags, with the firm");
for (const r of rows.filter((r) => r.status === "flag" && !/^(portfolio_not_separated|aum_without)/.test(r.reason))) console.log(`${r.firm}: ${cut(r.reason, 160)}`);
console.log("\n== 5c. rejected partners: 12 examples with the quote the model gave (title | quote)");
const rp = rows.filter((r) => r.field === "partner" && r.status === "rejected" && r.quote), st2 = Math.max(1, Math.floor(rp.length / 12));
for (let i = 0; i < rp.length && i < st2 * 12; i += st2) console.log(`${rp[i].firm} · ${rp[i].reason} · ${rp[i].value} · ${cut(rp[i].quote, 140)}`);
const rpf = new Map<string, number>(); for (const r of rows.filter((r) => r.field === "partner" && r.status === "rejected")) rpf.set(r.firm, (rpf.get(r.firm) ?? 0) + 1); console.log(`   rejected partners per firm: ${[...rpf].map(([k, v]) => `${k} ${v}`).join(", ")}`);
console.log("\n== 6. not enriched");
for (const r of rows.filter((r) => r.status === "not_enriched")) console.log(`${r.firm}: ${cut(r.reason, 200)}`);

console.log("\n== 7. accepted per firm (fields other than partner/portfolio) — firms with the fewest");
const per = new Map<string, Set<string>>(); for (const r of rows.filter((r) => r.status === "accepted" && r.field !== "partner" && r.field !== "portfolio")) per.set(r.firm, (per.get(r.firm) ?? new Set()).add(r.field));
for (const f of byFirm.keys()) if (!per.has(f)) per.set(f, new Set());
console.log([...per].sort((a, b) => a[1].size - b[1].size).slice(0, 10).map(([f, s]) => `${f}: ${s.size}`).join(" · "));
