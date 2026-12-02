#!/usr/bin/env node
/**
 * scripts/verify_existing_check.ts — how many values already in the database a company's own home / about / team / contact pages confirm (READS collected/batch_<N>/ and the database, free; owner, 2026-11-27, "verification mode").
 * For the values the database holds with no source (description, headquarters city, founding year, founders): would a short "does this page say it" message have confirmed them, with the pages the run already read?
 * It is an upper bound that needs no model: the founding year by the site's own founding sentence (siteFacts.ts), the city by an address or a declaration on the pages (headquarters.ts), the description by the share of its
 * words the pages carry (identityMismatch.ts), the founders by the full name beside a founder word. A value that passes here is one a verifying message would have a page to confirm it on; a value that does not may still be confirmed
 * by a model reading the page in its own way, and one that passes may still be refused by it. Nothing is written, nothing is called except the database read.
 *   BATCH=10 PROFILE_COST=0.0201 npx tsx scripts/verify_existing_check.ts
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";
import { decode } from "../lib/enrichment/collectedStore.ts";
import { foundedYearFromSite } from "../lib/enrichment/siteFacts.ts";
import { contactPageAddresses, hqStatementsIn, canonicalCity } from "../lib/enrichment/headquarters.ts";
import { identityOverlap } from "../lib/enrichment/identityMismatch.ts";
const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required."); process.exit(2); }
const db = createClient(url, key, { auth: { persistSession: false } });
const BATCH = process.env.BATCH ?? "10", dir = join(process.env.COLLECTED_DIR ?? "collected", `batch_${BATCH}`), PROFILE_COST = Number(process.env.PROFILE_COST ?? 0.0201);
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const OWN_PATH = /^\/?$|\/(?:about|about-us|team|our-team|company|contact|contact-us|leadership|management|who-we-are)(?:\/|$)/i;
type Src = { source_id: string; url: string; title?: string; content?: string; prompt_content?: string; source_type?: string; also_urls?: string[] };
(async () => {
  if (!existsSync(dir)) { console.log(`no ${dir}`); return; }
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")), ids = files.map((f) => f.replace(/\.json$/, ""));
  const rows = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < ids.length; i += 50) {
    const { data, error } = await db.from("startups").select("id, name, description, city, country, founded_year, founders").in("id", ids.slice(i, i + 50));
    if (error) { console.error(error.message); process.exit(1); }
    for (const r of data ?? []) rows.set(String(r.id), r as Record<string, unknown>);
  }
  const tally: Record<string, { onFile: number; pages: number; confirmed: number }> = { description: { onFile: 0, pages: 0, confirmed: 0 }, hq_city: { onFile: 0, pages: 0, confirmed: 0 }, founded_year: { onFile: 0, pages: 0, confirmed: 0 }, founders: { onFile: 0, pages: 0, confirmed: 0 } };
  let allFour = 0, allFourConfirmed = 0, pageTokens = 0, withPages = 0, prefixTokens = 0;
  const near: string[] = [];
  for (const f of files) {
    const id = f.replace(/\.json$/, ""), row = rows.get(id); if (!row) continue;
    const c = decode((JSON.parse(readFileSync(join(dir, f), "utf8")) as { collected: unknown }).collected) as Record<string, unknown>;
    const all = (c.allSources ?? []) as Src[];
    prefixTokens += all.filter((s) => /^[SW]\d+$/.test(s.source_id)).reduce((n, s) => n + `${s.prompt_content ?? s.content ?? ""}`.length / 3.5, 0);
    const own = all.filter((s) => s.source_type === "company_site" && [s.url, ...(s.also_urls ?? [])].some((u) => { try { return OWN_PATH.test(new URL(u).pathname); } catch { return false; } }));
    const text = own.map((s) => s.content ?? "").join("\n");
    const name = String(row.name ?? "");
    const has = { description: !!row.description, hq_city: !!row.city, founded_year: row.founded_year != null, founders: Array.isArray(row.founders) && (row.founders as unknown[]).length > 0 };
    const ok: Record<string, boolean> = {};
    if (has.founded_year) { const hit = foundedYearFromSite(text, new Date().getFullYear(), { companyName: name, ownSite: true }); ok.founded_year = !!hit && hit.year === Number(row.founded_year); }
    if (has.hq_city) { const cities = [...own.flatMap((s) => contactPageAddresses(s as never)), ...own.flatMap((s) => hqStatementsIn(s as never, name))].map((x) => canonicalCity(x.city)); ok.hq_city = cities.includes(canonicalCity(String(row.city))); }
    if (has.description) { const v = identityOverlap(String(row.description), text); ok.description = !!v && v.share >= 0.5; if (v && v.share >= 0.25 && v.share < 0.5) near.push(`${name} ${v.share.toFixed(2)}`); }
    if (has.founders) { const t = fold(text); ok.founders = (row.founders as Array<{ name?: string }>).every((p) => { const n = p?.name ? fold(p.name) : ""; const i = n ? t.indexOf(n) : -1; return i >= 0 && /found/.test(t.slice(Math.max(0, i - 150), i + n.length + 150)); }); }
    for (const k of Object.keys(tally)) { if (!(has as Record<string, boolean>)[k]) continue; tally[k].onFile++; if (text.length > 200) tally[k].pages++; if (ok[k]) tally[k].confirmed++; }
    if (text.length > 200) { pageTokens += text.length / 3.5; withPages++; }
    if (Object.values(has).every(Boolean)) { allFour++; if (Object.values(ok).every(Boolean)) allFourConfirmed++; }
  }
  const n = rows.size;
  console.log(`batch ${BATCH}: ${n} companies, the own pages read: home / about / team / contact (${withPages} with text, ~${Math.round(pageTokens / Math.max(withPages, 1))} tokens each; the shared prompt of the run ~${Math.round(prefixTokens / Math.max(n, 1))} tokens each)\n`);
  console.log("field          on file   with own pages   confirmed by them");
  for (const [k, t] of Object.entries(tally)) console.log(`${k.padEnd(14)} ${String(t.onFile).padStart(7)}   ${String(t.pages).padStart(14)}   ${String(t.confirmed).padStart(9)}  (${t.onFile ? Math.round((100 * t.confirmed) / t.onFile) : 0}% of those on file)`);
  console.log(`\ncompanies with all four on file: ${allFour}; all four confirmed: ${allFourConfirmed} (${n ? Math.round((100 * allFourConfirmed) / n) : 0}% of the batch)`);
  console.log(`if the profile extraction were skipped for those: about $${(allFourConfirmed * PROFILE_COST).toFixed(2)} of the run's profile cost ($${PROFILE_COST}/company), $${n ? ((allFourConfirmed * PROFILE_COST) / n).toFixed(4) : 0} a company over the batch — the funding and market calls still need the sources`);
  if (near.length) console.log(`descriptions with a word overlap of 0.25–0.5 (a model might confirm them): ${near.slice(0, 8).join(" · ")}`);
})();
