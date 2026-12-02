#!/usr/bin/env node
/**
 * scripts/scan_round_dates.ts — READ ONLY (owner, 2026-12-02: Legit Security's Series B $40M carried 2024-01-01, the announcement was 2023-09-20).
 * How many rows of funding_rounds in the whole database carry announcement_date = DATE (default 2024-01-01), with what precision and what source, and whether each has a provenance row for its date.
 *   npx tsx scripts/scan_round_dates.ts                 DATE=2024-01-01 is the default; DATE=2017-01-01 looks at another one
 *   COMPANIES="Legit Security,Heron Data" …              the rows of these companies, whatever their date
 *   WHOLE=1 npx tsx scripts/scan_round_dates.ts           the whole table: dates YYYY-01-01 and YYYY-MM-01 by precision (a "day" precision on a 01 is the suspect), and two rounds of a company with the same amount and the same date
 */
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { existsSync } from "fs";
if (existsSync(".env")) config({ path: ".env" });
const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required."); process.exit(1); }
const db = createClient(url, key, { auth: { persistSession: false } });
const DATE = process.env.DATE ?? "2024-01-01";
type R = Record<string, unknown> & { id: string; startup_id: string; round_type: string | null; amount_raised: number | null; announcement_date: string | null; source_url: string | null; created_at: string };
const host = (u: string | null) => { try { return new URL(u ?? "").hostname.replace(/^www\./, ""); } catch { return "(no source)"; } };
async function all(q: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<unknown[]> {
  const out: unknown[] = []; for (let from = 0; ; from += 1000) { const { data, error } = await q(from, from + 999); if (error) throw new Error(error.message); out.push(...(data ?? [])); if (!data || data.length < 1000) break; } return out;
}
async function whole(): Promise<void> {
  const rows = (await all((a, b) => db.from("funding_rounds").select("id, startup_id, round_type, amount_raised, announcement_date, announcement_date_precision, source_url, created_at").order("id").range(a, b))) as R[];
  console.log(`funding_rounds: ${rows.length} row(s) read`);
  const dated = rows.filter((r) => r.announcement_date);
  const pr = (r: R) => String(r.announcement_date_precision ?? "(none)");
  const tally = (list: R[]) => { const m = new Map<string, number>(); list.forEach((r) => m.set(pr(r), (m.get(pr(r)) ?? 0) + 1)); return [...m].map(([k, v]) => `${k} ${v}`).join(" · ") || "-"; };
  const jan1 = dated.filter((r) => /-01-01$/.test(r.announcement_date!)), first = dated.filter((r) => /-01$/.test(r.announcement_date!) && !/-01-01$/.test(r.announcement_date!));
  console.log(`\ndated rows: ${dated.length}; no date: ${rows.length - dated.length}`);
  console.log(`YYYY-01-01: ${jan1.length} (by precision: ${tally(jan1)}); the 2024-01-01 ones: ${jan1.filter((r) => r.announcement_date === "2024-01-01").length}`);
  console.log(`YYYY-MM-01 (not Jan 1): ${first.length} (by precision: ${tally(first)})`);
  console.log(`  suspect = a 01 with precision "day" or none: Jan 1 ${jan1.filter((r) => !r.announcement_date_precision || r.announcement_date_precision === "day").length}; other months ${first.filter((r) => !r.announcement_date_precision || r.announcement_date_precision === "day").length}`);
  const g = new Map<string, R[]>();
  for (const r of dated) if (r.amount_raised != null) { const k = `${r.startup_id}|${r.amount_raised}|${r.announcement_date}`; g.set(k, [...(g.get(k) ?? []), r]); }
  const dups = [...g.values()].filter((v) => v.length > 1);
  console.log(`\nsame company, same amount, same date: ${dups.length} group(s), ${dups.reduce((n, v) => n + v.length, 0)} rows`);
  const sNames = new Map<string, string>(); const ids = [...new Set(dups.slice(0, 8).flatMap((v) => v.map((r) => r.startup_id)))];
  if (ids.length) { const { data } = await db.from("startups").select("id, name").in("id", ids); for (const s of (data ?? []) as Array<{ id: string; name: string }>) sNames.set(s.id, s.name); }
  for (const v of dups.slice(0, 8)) console.log(`  ${sNames.get(v[0].startup_id) ?? v[0].startup_id}: ${v.map((r) => `${r.round_type}`).join(" / ")} · ${v[0].amount_raised} · ${v[0].announcement_date}`);
  const withJan1 = new Map<string, number>(); for (const r of jan1) withJan1.set(r.startup_id, (withJan1.get(r.startup_id) ?? 0) + 1);
  console.log(`\ncompanies with 2+ rounds on a Jan 1 (an import's year-only dates): ${[...withJan1.values()].filter((n) => n > 1).length}`);
}

(async () => {
  if (process.env.WHOLE === "1") { await whole(); return; }
  const { count: total } = await db.from("funding_rounds").select("id", { count: "exact", head: true });
  const names = (process.env.COMPANIES ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  let rows: R[];
  if (names.length) {
    const ids: string[] = [];
    for (const n of names) { const { data } = await db.from("startups").select("id").ilike("name", n); ids.push(...((data ?? []) as Array<{ id: string }>).map((x) => x.id)); }
    rows = (await all((a, b) => db.from("funding_rounds").select("*").in("startup_id", ids).range(a, b))) as R[];
  } else rows = (await all((a, b) => db.from("funding_rounds").select("*").eq("announcement_date", DATE).range(a, b))) as R[];
  console.log(`funding_rounds in the database: ${total}; ${names.length ? `rows of ${names.join(", ")}` : `rows with announcement_date = ${DATE}`}: ${rows.length}${total && !names.length ? ` (${((100 * rows.length) / total).toFixed(1)}%)` : ""}`);
  const by = (f: (r: R) => string) => { const m = new Map<string, number>(); rows.forEach((r) => m.set(f(r), (m.get(f(r)) ?? 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]); };
  console.log("\nby date precision:", by((r) => String(r.announcement_date_precision ?? "(none)")).map(([k, v]) => `${k} ${v}`).join(" · "));
  console.log("by source (top 8):", by((r) => host(r.source_url)).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(" · "));
  console.log("by month created (top 6):", by((r) => String(r.created_at).slice(0, 7)).slice(0, 6).map(([k, v]) => `${k} ${v}`).join(" · "));
  // provenance of the date: field_provenance rows `funding_rounds.<id>.announcement_date`
  let withProv = 0; const provOf = new Map<string, { source_url: string | null; evidence_quote: string | null }>();
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const { data } = await db.from("field_provenance").select("field, source_url, evidence_quote").in("field", chunk.map((r) => `funding_rounds.${r.id}.announcement_date`));
    for (const p of (data ?? []) as Array<{ field: string; source_url: string | null; evidence_quote: string | null }>) provOf.set(p.field.split(".")[1], p);
  }
  withProv = rows.filter((r) => provOf.has(r.id)).length;
  console.log(`with a provenance row for the date: ${withProv} of ${rows.length}; without: ${rows.length - withProv}`);
  const sNames = new Map<string, string>();
  const sids = [...new Set(rows.map((r) => r.startup_id))];
  for (let i = 0; i < sids.length; i += 200) { const { data } = await db.from("startups").select("id, name").in("id", sids.slice(i, i + 200)); for (const s of (data ?? []) as Array<{ id: string; name: string }>) sNames.set(s.id, s.name); }
  const ex = names.length ? rows : rows.filter((r) => provOf.has(r.id)).slice(0, 2).concat(rows.filter((r) => !provOf.has(r.id)).slice(0, 3));
  console.log(`\n${names.length ? "rows" : "5 examples (2 with a date provenance row if any, the rest without)"}:`);
  for (const r of ex) console.log(`  ${sNames.get(r.startup_id) ?? r.startup_id} | ${r.round_type ?? "?"} ${r.amount_raised ?? "no amount"} | ${r.announcement_date} (${r.announcement_date_precision ?? "?"}) | ${host(r.source_url)} | created ${String(r.created_at).slice(0, 10)} | id ${r.id}${provOf.has(r.id) ? ` | date source: ${host(provOf.get(r.id)!.source_url)}` : " | no date provenance"}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
