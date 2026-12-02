#!/usr/bin/env node
/**
 * scripts/scan_acquired_by.ts — every acquired_by in the database that looks wrong (READS only, free, no correction; owner, 2026-12-02: Spaceship "Toro", CheckMarket "Inc").
 * Flags, each with its reason: the name is only a legal suffix (Inc, Ltd, LLC, GmbH, Corp …); the name is one short word (4 letters or fewer); the name does not appear as a whole word in the quote of its own provenance row
 * (field_provenance, field acquired_by — or status / exit_date when it has none); no provenance row at all. Prints the full list and writes acquired_by_scan.csv. Nothing is changed.
 *   npx tsx scripts/scan_acquired_by.ts
 */
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "fs";
const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required."); process.exit(2); }
const db = createClient(url, key, { auth: { persistSession: false } });
const SUFFIX = /^(?:inc|incorporated|ltd|limited|llc|llp|lp|plc|gmbh|ag|sa|sas|srl|spa|bv|nv|oy|ab|as|kk|pty|corp|corporation|co|company|group|holdings?|the)\.?$/i;
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wholeWord = (name: string, text: string) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(fold(name)).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "u").test(fold(text));
type Row = { id: string; name: string; status: string | null; acquired_by: string | null; exit_date: string | null };
(async () => {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("startups").select("id, name, status, acquired_by, exit_date").not("acquired_by", "is", null).order("name").range(from, from + 999);
    if (error) { console.error(error.message); process.exit(1); }
    rows.push(...((data ?? []) as Row[])); if ((data ?? []).length < 1000) break;
  }
  const prov = new Map<string, Array<{ field: string; value: unknown; source_url: string | null; evidence_quote: string | null }>>();
  for (let i = 0; i < rows.length; i += 100) {
    const ids = rows.slice(i, i + 100).map((r) => r.id);
    const { data } = await db.from("field_provenance").select("startup_id, field, value, source_url, evidence_quote").in("startup_id", ids).in("field", ["acquired_by", "status", "exit_date"]);
    for (const p of (data ?? []) as Array<{ startup_id: string; field: string; value: unknown; source_url: string | null; evidence_quote: string | null }>) (prov.get(p.startup_id) ?? prov.set(p.startup_id, []).get(p.startup_id)!).push(p);
  }
  const out: Array<Record<string, string>> = [];
  for (const r of rows) {
    const by = (r.acquired_by ?? "").trim(), why: string[] = [];
    const words = by.split(/\s+/).filter(Boolean);
    if (words.length && words.every((w) => SUFFIX.test(w))) why.push("only a legal suffix");
    if (words.length === 1 && by.replace(/[^\p{L}\p{N}]/gu, "").length <= 4) why.push("one short word");
    const ps = prov.get(r.id) ?? [];
    const own = ps.filter((p) => p.field === "acquired_by"), quotes = (own.length ? own : ps).map((p) => p.evidence_quote ?? "").filter(Boolean);
    if (!ps.length) why.push("no provenance row");
    else if (!quotes.length) why.push("no quote in its provenance");
    else if (!quotes.some((q) => wholeWord(by, q))) why.push("the name is not a whole word in its quote");
    if (why.length) out.push({ company: r.name, id: r.id, status: r.status ?? "", acquired_by: by, exit_date: r.exit_date ?? "", why: why.join("; "), quote: (quotes[0] ?? "").slice(0, 160).replace(/\s+/g, " "), source: (own[0] ?? ps[0])?.source_url ?? "" });
  }
  console.log(`${rows.length} companies have an acquired_by; ${out.length} look wrong (full list below, nothing corrected):\n`);
  const by = new Map<string, number>(); for (const o of out) for (const w of o.why.split("; ")) by.set(w, (by.get(w) ?? 0) + 1);
  console.log(`by reason: ${[...by].map(([w, n]) => `${w} ×${n}`).join(" · ")}\n`);
  for (const o of out) console.log(`• ${o.company} — acquired_by "${o.acquired_by}" (${o.status}, exit ${o.exit_date || "—"}) — ${o.why}\n    quote: "${o.quote}"\n    ${o.source}`);
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  writeFileSync("acquired_by_scan.csv", "﻿" + [["company", "id", "status", "acquired_by", "exit_date", "why", "quote", "source"].join(","), ...out.map((o) => ["company", "id", "status", "acquired_by", "exit_date", "why", "quote", "source"].map((c) => q(o[c])).join(","))].join("\r\n") + "\r\n");
  console.log(`\nacquired_by_scan.csv: ${out.length} row(s).`);
})();
