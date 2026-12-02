#!/usr/bin/env node
/**
 * scripts/write_preview_report.ts — the report of a write PREVIEW (a dry pass FROM_COLLECTED; READS files only, writes nothing; owner, 2026-12-02).
 *   1. how many values per field the write would write, against the reviewed dry report (and the companies a field lost);
 *   2. every value already on file that the write would replace, fill inside a list entry or remove (existing_changes.csv, written by the preview) — company, field, old → new;
 *   3. the exclusions: founder names that are not a person's name; each founder's title against its quote; every founder_linkedin that no founder verified in the run stands behind (collected profile founders);
 *      and the named exclusions asked for (EXPECT_ABSENT="Company|field|text;…").
 *   PREVIEW=pilot_report_write_preview.csv DRY=pilot_report_dry.csv CHANGES=existing_changes.csv BATCH_NO=10 npx tsx scripts/write_preview_report.ts
 */
import { existsSync, readFileSync, readdirSync } from "fs";
import { join } from "path";
import { parseCsv } from "../lib/enrichment/acceptance.ts";
import { decode } from "../lib/enrichment/collectedStore.ts";
import { isHeadlinePhrase } from "../lib/enrichment/people.ts";
import { samePersonName } from "../lib/enrichment/linkedin.ts";
const PREVIEW = process.env.PREVIEW ?? "pilot_report_write_preview.csv", DRY = process.env.DRY ?? "pilot_report_dry.csv", CHANGES = process.env.CHANGES ?? "existing_changes.csv";
const BATCH = process.env.BATCH_NO ?? "10", COLLECTED = process.env.COLLECTED_DIR ?? `collected/batch_${BATCH}`;
const load = (p: string) => { if (!existsSync(p)) return null; const [h, ...b] = parseCsv(readFileSync(p, "utf8").replace(/^﻿/, "")); return b.map((r) => Object.fromEntries(h.map((c, i) => [c, r[i] ?? ""]))) as Array<Record<string, string>>; };
const prev = load(PREVIEW), dry = load(DRY);
if (!prev) { console.error(`${PREVIEW} is missing — run the preview first`); process.exit(2); }
const real = (rs: Array<Record<string, string>>) => rs.filter((r) => r.field && r.field !== "(nothing)");
const count = (rs: Array<Record<string, string>>) => { const m = new Map<string, number>(); for (const r of real(rs)) m.set(r.field, (m.get(r.field) ?? 0) + 1); return m; };
const p = count(prev), d = dry ? count(dry) : new Map<string, number>();
console.log(`1. VALUES THE WRITE WOULD WRITE (${real(prev).length} rows, ${new Set(real(prev).map((r) => r.company_id)).size} companies; the reviewed dry report: ${dry ? real(dry).length : "?"} rows)\nfield                      preview   dry report   difference`);
for (const f of [...new Set([...p.keys(), ...d.keys()])].sort()) console.log(`${f.padEnd(26)} ${String(p.get(f) ?? 0).padStart(7)} ${String(d.get(f) ?? 0).padStart(12)} ${String((p.get(f) ?? 0) - (d.get(f) ?? 0)).padStart(11)}`);
if (dry) {
  const key = (r: Record<string, string>) => `${r.company_id}|${r.field}|${r.after}`;
  const inPrev = new Set(real(prev).map(key)), gone = real(dry).filter((r) => !inPrev.has(key(r)));
  const added = real(prev).filter((r) => !new Set(real(dry).map(key)).has(key(r)));
  console.log(`\n   in the dry report and not in the preview: ${gone.length}${gone.length ? "\n" + gone.slice(0, 60).map((r) => `     − ${r.company} · ${r.field}: ${r.after.slice(0, 90)}`).join("\n") : ""}`);
  console.log(`   in the preview and not in the dry report: ${added.length}${added.length ? "\n" + added.slice(0, 60).map((r) => `     + ${r.company} · ${r.field}: ${r.after.slice(0, 90)}`).join("\n") : ""}`);
}
const ch = load(CHANGES);
console.log(`\n2. VALUES ALREADY ON FILE THAT THE WRITE WOULD CHANGE (${CHANGES})`);
if (!ch) console.log("   no file: the preview was not run with EXISTING_CHANGES_FILE (or nothing on file changes)");
else {
  const cols = ["company_id", "company", "column", "kind", "entry", "subfield", "old", "new"];
  const rows = parseCsv(readFileSync(CHANGES, "utf8").replace(/^﻿/, "")).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i] ?? ""]))) as Array<Record<string, string>>;
  const by = new Map<string, number>(); for (const r of rows) by.set(`${r.column} · ${r.kind}`, (by.get(`${r.column} · ${r.kind}`) ?? 0) + 1);
  console.log(`   ${rows.length} change(s): ${[...by].map(([k, n]) => `${k} ×${n}`).join(", ") || "none"}`);
  for (const r of rows.filter((x) => x.kind !== "filled")) console.log(`   ${r.kind.toUpperCase().padEnd(9)} ${r.company} · ${r.column}${r.entry ? ` [${r.entry}${r.subfield ? "." + r.subfield : ""}]` : ""}: ${r.old.slice(0, 90)} → ${r.new.slice(0, 90)}`);
  const fills = rows.filter((x) => x.kind === "filled");
  console.log(`   (${fills.length} empty sub-field(s) of an entry on file filled — a link or a bio on a founder already there: ${fills.slice(0, 10).map((r) => `${r.company}/${r.entry}.${r.subfield}`).join("; ")}${fills.length > 10 ? " …" : ""})`);
}
console.log(`\n3. EXCLUSIONS`);
const founders = real(prev).filter((r) => r.field === "founder");
const bad = founders.filter((r) => isHeadlinePhrase(r.after.split(" — ")[0]));
console.log(`   founder names that are a headline: ${bad.length ? bad.map((r) => `${r.company}: ${r.after}`).join(" | ") : "none"}`);
const altshare = founders.filter((r) => /^altshare/i.test(r.company));
console.log(`   Altshare founder rows: ${altshare.length ? altshare.map((r) => r.after).join(" | ") : "none"}`);
const candi = founders.filter((r) => /^candi solar/i.test(r.company));
console.log(`   Candi Solar founder rows: ${candi.length ? candi.map((r) => `${r.after}   ← "${r.quote.slice(0, 80)}"`).join("\n      ") : "none"}`);
const verified = new Map<string, string[]>();
if (existsSync(COLLECTED)) for (const f of readdirSync(COLLECTED).filter((x) => x.endsWith(".json"))) {
  try { const c = decode((JSON.parse(readFileSync(join(COLLECTED, f), "utf8")) as { collected: { profile?: unknown } }).collected) as { profile?: { profile?: { founders?: Array<{ name: string }> } } }; verified.set(f.replace(/\.json$/, ""), (c.profile?.profile?.founders ?? []).map((x) => x.name)); } catch { /* */ }
}
const links = real(prev).filter((r) => r.field === "founder_linkedin");
const orphan = links.filter((r) => { const name = r.after.split(" — ")[0]; return !(verified.get(r.company_id) ?? []).some((v) => samePersonName(v, name)); });
console.log(`   founder_linkedin rows: ${links.length}; without a founder verified in the run: ${orphan.length}${orphan.length ? "\n" + orphan.map((r) => `     ${r.company}: ${r.after.slice(0, 90)}`).join("\n") : ""}`);
for (const e of (process.env.EXPECT_ABSENT ?? "").split(";").map((x) => x.trim()).filter(Boolean)) {
  const [co, field, text] = e.split("|"); const hit = real(prev).filter((r) => r.company.toLowerCase() === co.toLowerCase() && (!field || r.field === field) && (!text || r.after.toLowerCase().includes(text.toLowerCase())));
  console.log(`   ${hit.length ? "PRESENT ⛔" : "absent ✓"}  ${e}${hit.length ? "  → " + hit.map((r) => r.after.slice(0, 80)).join(" | ") : ""}`);
}
