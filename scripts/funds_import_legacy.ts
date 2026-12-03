#!/usr/bin/env node
/**
 * NOT USED NOW (owner, 2026-12-03: "we start new"): importing the old list would put ~550 empty firms in the directory. The old ids are linked by domain, for the firms that ARE written, by funds_write.ts (legacyIdsByDomain).
 * scripts/funds_import_legacy.ts — the 558 records of the old directory (`investors`) as MINIMAL firms in the funds tables, linked by id (owner, 2026-12-02: the platform runs on one entity).
 *   npx tsx scripts/funds_import_legacy.ts                                   # DRY: reads the two tables, writes cache/funds_runs/legacy_import/plan.csv and prints the counts; changes nothing
 *   WRITE=1 CONFIRM=<the number of firms to create shown by the dry run> [HOLD="Nagoya University Venture Capital (NUVC),Target Ventures (Stuttgart)"] npx tsx scripts/funds_import_legacy.ts
 * Takes only name, website and the old id (Aviv's own list: source_type 'manual'); the old description, headquarters, fund size are NOT copied (unverified, never shown as facts). The old table is not touched.
 * A record that is already a firm is only linked; two records with one domain become one firm with two ids. Needs SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (source ~/start.sh).
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "fs";
import { createClient } from "@supabase/supabase-js";
import { planLegacyImport, type LegacyRow, type ExistingFirm } from "../lib/funds/legacyImport.ts";

const E = (n: string, d = "") => process.env[n] ?? d;
const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const q = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

(async () => {
  const leg = await db.from("investors").select("id, name, website, firm_type").order("name").limit(5000);
  if (leg.error) { console.error(`⛔ investors: ${leg.error.message}`); process.exit(1); }
  const ex = await db.from("fund_firms").select("id, name, website, legacy_investor_ids").limit(5000);
  if (ex.error) { console.error(`⛔ fund_firms: ${ex.error.message}`); process.exit(1); }
  const ov = "docs/vc_funds/stage0/alias_draft/class_overrides.json", notInstitutions = existsSync(ov) ? ((JSON.parse(readFileSync(ov, "utf8")).not_institution ?? []) as string[]) : [];
  // KEEP_SEPARATE="Name A,Name B": list records the owner keeps apart from the firm that shares their website (each its own firm, no website)
  const keepSeparate = E("KEEP_SEPARATE").split(",").map((x) => x.trim()).filter(Boolean);
  // HOLD="Name A,Name B": candidates, no entity yet (owner, 2026-12-03): not created, not merged, they stay in the rounds under their name
  const holdBack = E("HOLD").split(",").map((x) => x.trim()).filter(Boolean);
  const plan = planLegacyImport((leg.data ?? []) as LegacyRow[], (ex.data ?? []) as ExistingFirm[], { keepSeparate, notInstitutions, holdBack });
  mkdirSync("cache/funds_runs/legacy_import", { recursive: true });
  const rows = [["action", "name", "website", "legacy_ids", "type", "note"],
    ...plan.create.map((c) => ["create", c.name, c.website, c.legacy_investor_ids.join(" | "), c.investor_type, c.note || (c.merged_names.length > 1 ? c.merged_names.join(" | ") : "")]),
    ...plan.link.map((l) => ["link", l.firm_name, "", l.add_ids.join(" | "), "", `existing firm, matched by ${l.basis}`]),
    ...plan.skipped.map((s) => ["skip", s.name, "", s.id, "", s.reason])];
  writeFileSync("cache/funds_runs/legacy_import/plan.csv", "﻿" + rows.map((r) => r.map(q).join(",")).join("\n") + "\n");
  console.log(`old records: ${leg.data?.length} · existing firms: ${ex.data?.length}\nto create: ${plan.create.length} (${plan.create.filter((c) => !c.website).length} without a website) · to link to an existing firm: ${plan.link.length} · skipped: ${plan.skipped.length}`);
  if (plan.groups.length) console.log(`\nrecords with one domain, merged into one firm (confirm the name):\n${plan.groups.map((g) => `  ${g.name}  ←  ${g.names.join(" | ")}`).join("\n")}`);
  if (plan.link.length) console.log(`\nlinked to a firm that already exists:\n${plan.link.map((l) => `  ${l.firm_name}  +${l.add_ids.length} id (${l.basis})`).join("\n")}`);
  console.log("\n→ cache/funds_runs/legacy_import/plan.csv");
  if (E("WRITE") !== "1") { console.log(`DRY: nothing was written. To write: WRITE=1 CONFIRM=${plan.create.length}`); return; }
  if (E("CONFIRM") !== String(plan.create.length)) { console.error(`CONFIRM must be ${plan.create.length} (the number of firms to create).`); process.exit(2); }
  const today = new Date().toISOString().slice(0, 10);
  let created = 0, linked = 0;
  for (const c of plan.create) {
    const ins = await db.from("fund_firms").insert({ name: c.name, website: c.website, depth: "minimal", on_aviv_list: true, investor_type: c.investor_type, scope_status: "in_scope", legacy_investor_ids: c.legacy_investor_ids }).select("id").single();
    if (ins.error) { console.error(`⛔ ${c.name}: ${ins.error.message}`); process.exit(1); }
    const prov = [{ entity_type: "firm", entity_id: ins.data.id, field: "firm.name", value: c.name, source_type: "manual", valid_from: today }, ...(c.website ? [{ entity_type: "firm", entity_id: ins.data.id, field: "firm.website", value: c.website, source_type: "manual", valid_from: today }] : [])];
    const pr = await db.from("fund_provenance").insert(prov); if (pr.error) { console.error(`⛔ provenance ${c.name}: ${pr.error.message}`); process.exit(1); }
    created++;
  }
  for (const l of plan.link) {
    const cur = await db.from("fund_firms").select("legacy_investor_ids").eq("id", l.firm_id).single(); if (cur.error) { console.error(`⛔ ${l.firm_name}: ${cur.error.message}`); process.exit(1); }
    const ids = [...new Set([...(cur.data.legacy_investor_ids ?? []), ...l.add_ids])];
    const up = await db.from("fund_firms").update({ legacy_investor_ids: ids, updated_at: new Date().toISOString() }).eq("id", l.firm_id); if (up.error) { console.error(`⛔ ${l.firm_name}: ${up.error.message}`); process.exit(1); }
    linked++;
  }
  console.log(`\n✅ created ${created} firms, linked ${linked} existing firms. The old table was not touched.`);
})();
