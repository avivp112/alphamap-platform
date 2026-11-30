#!/usr/bin/env node
/**
 * scripts/funds_review_sheet.ts — the sheet a person checks against the firms' own sites: 10 firms, every value we hold with the page it came from, a verdict column to fill (נכון / שגוי / חסר).
 *   npx tsx scripts/funds_review_sheet.ts            # reads cache/funds_runs/write_plan/plan.json (made by funds_write.ts, dry or not); picks 10 firms
 *   FIRMS="Lux Capital,TCV,…" npx tsx scripts/funds_review_sheet.ts
 * Verdict: נכון = the value is right · שגוי = wrong (write the right one in "correct value") · חסר = the site HAS it and we have none (write it in "correct value").
 * Writes cache/funds_runs/review_sheet/review_10.csv (UTF-8 with BOM: opens in Excel and Google Sheets). Read-only; no model, no network.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import type { FirmPlan, Prov } from "../lib/funds/writePlan.ts";

const file = process.env.PLAN ?? "cache/funds_runs/write_plan/plan.json";
if (!existsSync(file)) { console.error(`missing ${file}: run scripts/funds_write.ts (dry) first`); process.exit(2); }
const plans = JSON.parse(readFileSync(file, "utf8")) as FirmPlan[];
const hash = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const want = (process.env.FIRMS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
// POOL=<csv with canonical_name>: choose only among the firms of that list (a new tier), e.g. POOL=docs/vc_funds/stage0/tier2_input_verified.csv
const pool = process.env.POOL ? new Set(readFileSync(process.env.POOL, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).slice(1).map((l) => (l.startsWith('"') ? l.slice(1, l.indexOf('"', 1)) : l.split(",")[0]).trim()).filter(Boolean)) : null;
const rich = plans.filter((p) => (!pool || pool.has(p.name)) && Object.keys(p.columns).length >= 3 && p.people.length >= 5);
const chosen = want.length ? want.map((n) => plans.find((p) => p.name === n)).filter(Boolean) as FirmPlan[] : [...rich].sort((a, b) => hash(a.name) - hash(b.name)).slice(0, 10);

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s).replace(/\s+/g, " ");
const q = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const provOf = (p: FirmPlan, field: string): Prov[] => p.prov.filter((x) => x.field === field);
const src = (pr: Prov[]) => [...new Set(pr.map((x) => x.source_url).filter(Boolean))].join(" | ");

const rows: string[][] = [];
for (const p of chosen) {
  const add = (field: string, ours: string, pr: Prov[] = [], quote = "") => rows.push([p.name, p.website, field, ours || "(none found)", src(pr), cut(quote || pr.map((x) => x.evidence_quote ?? "").filter(Boolean).join(" ¦ "), 220), "", ""]);
  const c = p.columns as Record<string, unknown>;
  add("type of firm (from Aviv's list)", p.investor_type ?? "");
  add("headquarters (only when the site says so)", c.hq_city ? `${c.hq_city}, ${c.hq_country}` : "", provOf(p, "firm.headquarters"));
  add("offices", Array.isArray(c.offices) ? (c.offices as Array<Record<string, string>>).map((o) => (o.city ? `${o.city}, ${o.country}` : o.country)).join(" · ") : "", provOf(p, "firm.office"));
  add("founded", c.founded_year ? String(c.founded_year) : "", provOf(p, "firm.founded_year"));
  add("stages", ((c.stages as string[]) ?? []).join(", "), provOf(p, "firm.stages"));
  add("sectors", ((c.sectors as string[]) ?? []).join(", "), provOf(p, "firm.sectors"));
  add("geographies", ((c.geographies as string[]) ?? []).join(", "), provOf(p, "firm.geographies"));
  add("check size (as written)", (c.check_size_text as string) ?? "", provOf(p, "firm.check_size"));
  add("AUM (as written)", (c.aum_text as string) ?? "", provOf(p, "firm.aum"));
  add("description (the platform's sentence, built from the values above)", p.computed.description ?? "");
  const th = provOf(p, "firm.thesis_point"); if (th.length) th.forEach((t, i) => add(`thesis point ${i + 1}`, String(t.value), [t], t.evidence_quote ?? "")); else add("thesis points", "");
  const sen = p.people.filter((x) => x.seniority === "senior_investor");
  add(`senior investors: count (shown as "unknown" when >30% of people have no known role)`, `${p.computed.senior_investors} (of ${p.computed.senior_n} people found)`);
  add("senior investors: who", sen.slice(0, 12).map((x) => `${x.full_name} — ${x.title}`).join(" ; ") + (sen.length > 12 ? ` ; … +${sen.length - 12}` : ""), sen.slice(0, 1).map((x) => x.prov));
  const port = provOf(p, "firm.portfolio_listed")[0]; add("companies the site lists as its portfolio (count)", port ? String((port.value as unknown[]).length) : "", port ? [port] : []);
}
const head = ["firm", "site (open it)", "field", "our value", "page it came from", "the firm's own words (quote)", "verdict: נכון / שגוי / חסר", "correct value (if שגוי or חסר)"];
mkdirSync("cache/funds_runs/review_sheet", { recursive: true });
writeFileSync("cache/funds_runs/review_sheet/review_10.csv", "﻿" + [head, ...rows].map((r) => r.map(q).join(",")).join("\n") + "\n");
console.log(`${chosen.length} firms: ${chosen.map((p) => p.name).join(" · ")}\n${rows.length} rows → cache/funds_runs/review_sheet/review_10.csv`);
