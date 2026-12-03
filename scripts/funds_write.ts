#!/usr/bin/env node
/**
 * scripts/funds_write.ts — writes APPROVED dry-run reports to the funds tables (fund_firms, fund_people, fund_provenance). No model, no network except the database; $0.
 *
 *   LAYERS="tier1e_rules,people1,people2,offices2,thesis2" INPUT=docs/vc_funds/stage0/tier1_input_verified.csv npx tsx scripts/funds_write.ts       # DRY: prints and saves what would be written; touches nothing
 *   WRITE=1 CONFIRM=<the number of firms shown by the dry run> LAYERS=… INPUT=… npx tsx scripts/funds_write.ts                                      # writes
 *
 * LAYERS: the approved reports in order (cache/funds_runs/<label>/firms_report_dry.csv); for each firm and group of fields the LAST layer that has the group wins.
 * Requires first: the funds migration (20261210000000) and docs/vc_funds/proposed_migration_seniority.sql, applied by Aviv. Writes only from a commit that is on the server, after the regression gate (docs/process.md).
 * The type of firm is Aviv's list's; the site's is never written over it.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { planAll, splitIds, legacyIdsByDomain, type Layer, type Row, type ListInfo } from "../lib/funds/writePlan.ts";
import { applyPlans, type FundsDb, type ProvRow } from "../lib/funds/writeApply.ts";
import { reapplyRules } from "../lib/funds/reapply.ts";
import { parseOwnerFacts } from "../lib/funds/ownerFacts.ts";

const E = (n: string, d = "") => process.env[n] ?? d;
const parse2 = (t: string): string[][] => { const out: string[][] = []; let row: string[] = [], f = "", q = false; t = t.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; } else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; } else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); } return out; };
const parse = (t: string): Row[] => { const out: string[][] = []; let row: string[] = [], f = "", q = false; t = t.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; } else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); }
  const [h, ...b] = out; return b.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); };

const inputs = E("INPUT", "docs/vc_funds/stage0/tier1_input_verified.csv").split(",").map((x) => x.trim()).filter(Boolean), linkFile = E("LINKS", "docs/vc_funds/stage0/alias_draft/entity_list_link.csv");
const labels = E("LAYERS").split(",").map((s) => s.trim()).filter(Boolean);
if (!labels.length) { console.error('LAYERS="tier1e_rules,people1,…" is required (the approved reports, in order)'); process.exit(2); }
const links = existsSync(linkFile) ? parse(readFileSync(linkFile, "utf8")) : [];
const extraLinks = E("LINKS2", "docs/vc_funds/stage0/tier1_list_ids.csv");     // list records of firms the entity file does not cover (a list that spells the name differently)
if (existsSync(extraLinks)) for (const l of parse(readFileSync(extraLinks, "utf8"))) links.push({ entity_display_name: l.canonical_name, list_record_id: l.list_record_ids });
const list: ListInfo[] = inputs.flatMap((f) => parse(readFileSync(f, "utf8"))).map((r) => { const name = (r.canonical_name || r.name).trim();
  const type = (r["type (Aviv)"] || r.type || "").trim().toLowerCase(), website = (r.website_final || r["website (to fill: the firm's own site)"] || r.website || "").trim();
  return { name, website, type, legacy_ids: [...new Set(links.filter((l) => l.entity_display_name === name).flatMap((l) => splitIds(l.list_record_id)))] }; }).filter((l) => l.name && l.website);
const types = new Map(list.filter((l) => l.type).map((l) => [l.name.toLowerCase(), l.type]));
const layers: Layer[] = labels.map((label) => { const f = `cache/funds_runs/${label}/firms_report_dry.csv`; if (!existsSync(f)) { console.error(`missing ${f}`); process.exit(2); } return { label, rows: reapplyRules(parse(readFileSync(f, "utf8")), types).rows }; });   // the CURRENT rules on every layer, whenever its run was made

// the owner's facts (docs/vc_funds/owner_facts.csv): loaded LAST, not re-judged by the rules; a row needs its page and its sentence
const ownerFile = E("OWNER_FACTS", "docs/vc_funds/owner_facts.csv");
if (E("OWNER_FACTS") !== "0" && existsSync(ownerFile)) {
  const [oh, ...ob] = parse2(readFileSync(ownerFile, "utf8")); const { rows: orows, refused } = parseOwnerFacts(ob.map((r) => Object.fromEntries(oh.map((k, i) => [k, r[i] ?? ""]))));
  if (orows.length) layers.push({ label: "owner_facts", rows: orows });
  console.log(`owner facts: ${orows.length} used${refused.length ? `, ${refused.length} NOT USED (${refused.map((r) => `line ${r.line} ${r.firm}/${r.field}: ${r.why}`).join(" · ")})` : ""}`);
}
const { plans, totals } = planAll(list, layers);
const dir = "cache/funds_runs/write_plan"; mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/plan.json`, JSON.stringify(plans, null, 1));
const q = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
writeFileSync(`${dir}/firms_summary.csv`, "﻿" + ["firm,type_aviv,columns,people,senior_investors,description,gaps", ...plans.map((p) => [p.name, p.investor_type, Object.keys(p.columns).join(" "), p.people.length, p.computed.senior_investors, p.computed.description ?? "", p.gaps.join(" · ")].map(q).join(","))].join("\n") + "\n");
console.log(`layers: ${labels.join(" → ")}\n${JSON.stringify(totals)}\n`);
for (const p of plans) console.log(`${p.name.padEnd(28)} ${String(Object.keys(p.columns).length).padStart(2)} columns · ${String(p.people.length).padStart(3)} people · senior ${String(p.computed.senior_investors).padEnd(7)} · ${p.computed.description ? "description" : "no description"}${p.gaps.length ? " · " + p.gaps.join(" · ").slice(0, 90) : ""}`);
console.log(`\n→ ${dir}/plan.json and firms_summary.csv`);
if (E("WRITE") !== "1") { console.log(`DRY: nothing was written. To write: WRITE=1 CONFIRM=${plans.length} (the number of firms above) with the same LAYERS.`); process.exit(0); }
if (E("CONFIRM") !== String(plans.length)) { console.error(`CONFIRM must be ${plans.length} (the number of firms of this plan).`); process.exit(2); }

(async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const probe = await sb.from("fund_people").select("seniority").limit(1);
  if (probe.error) { console.error(`⛔ the seniority migration is not applied (${probe.error.message}). Run docs/vc_funds/proposed_migration_seniority.sql first. Nothing was written.`); process.exit(3); }
  const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
  const db: FundsDb = {
    async findFirm(name, website) {
      const r = await sb.from("fund_firms").select("id, legacy_investor_ids").eq("name", name).maybeSingle(); fail(r.error);
      if (r.data || !website) return r.data as { id: string; legacy_investor_ids: string[] | null } | null;
      const domain = website.toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");        // the same rule as the generated column website_domain
      const d = await sb.from("fund_firms").select("id, legacy_investor_ids").eq("website_domain", domain).maybeSingle(); fail(d.error); return d.data as { id: string; legacy_investor_ids: string[] | null } | null;
    },
    async insertFirm(row) { const r = await sb.from("fund_firms").insert(row).select("id").single(); fail(r.error); return r.data as { id: string }; },
    async updateFirm(id, cols) { const r = await sb.from("fund_firms").update(cols).eq("id", id); fail(r.error); },
    async upsertPerson(firmId, p) { const r = await sb.from("fund_people").upsert({ firm_id: firmId, ...p }, { onConflict: "firm_id,full_name" }).select("id").single(); fail(r.error); return r.data as { id: string }; },
    async currentProv(t, id, field) { const r = await sb.from("fund_provenance").select("*").eq("entity_type", t).eq("entity_id", id).eq("field", field).is("valid_to", null); fail(r.error); return (r.data ?? []) as ProvRow[]; },
    async closeProv(ids, validTo) { const r = await sb.from("fund_provenance").update({ valid_to: validTo }).in("id", ids); fail(r.error); },
    async insertProv(rows) { const r = await sb.from("fund_provenance").insert(rows); fail(r.error); },
  };
  // the old id of each firm that is written (by its domain): the watchlist, the SEC filings and the tier keep working for it; no empty firm is made for an old record
  const old = await sb.from("investors").select("id, website").limit(5000);
  const linked = old.error ? plans : legacyIdsByDomain(plans, (old.data ?? []) as Array<{ id: string; website: string | null }>);
  if (old.error) console.warn(`(the old directory could not be read, no old ids linked: ${old.error.message})`);
  const res = await applyPlans(linked, db, new Date().toISOString().slice(0, 10));
  console.log(`\n✅ written: ${JSON.stringify(res)}`);
})().catch((e) => { console.error(`⛔ ${e.message}`); process.exit(1); });
