#!/usr/bin/env node
/**
 * scripts/funds_find_sites.ts — a proposed website for each firm of a tier, checked, so that a person only confirms. Run where the internet is open (Cloud Shell).
 *   TIER=2_full_next npx tsx scripts/funds_find_sites.ts                      # reads docs/vc_funds/stage0/queue_prioritized_v2.csv
 * For each firm: a search ("<name> venture capital firm website", Serper; one call per firm, a few cents in all), the best result that is not a directory / database / news / social site, then checkSite
 * (status 200, same domain, the name on the page, not parked). Writes docs/vc_funds/stage0/<tier>_input_proposed.csv in the same columns as tier1_input_verified.csv, with website_final filled when the check is OK
 * and left EMPTY when it is not: the empty ones are the only ones a person has to look at. Nothing is written to the database. No LinkedIn / PitchBook / Crunchbase is read: they are only excluded from the results.
 */
import { readFileSync, writeFileSync, existsSync } from "fs";
import { createSearchProviderState, webSearch } from "../lib/enrichment/searchProviders.ts";   // Serper first, Jina Search backs it up when Serper fails
import { checkSite } from "../lib/funds/siteCheck.ts";
import { rankSites } from "../lib/funds/siteFind.ts";

const E = (n: string, d = "") => process.env[n] ?? d;
const tier = E("TIER", "2_full_next"), src = E("INPUT", "docs/vc_funds/stage0/queue_prioritized_v2.csv"), outFile = E("OUT", `docs/vc_funds/stage0/${tier.split("_")[0]}_input_proposed.csv`);
if (!process.env.SERP_KEY && !process.env.JINA_API_KEY) { console.error("neither SERP_KEY nor JINA_API_KEY is set (source ~/start.sh)."); process.exit(2); }
const parse = (t: string): Record<string, string>[] => { const out: string[][] = []; let row: string[] = [], f = "", q = false; t = t.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; } else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); }
  const [h, ...b] = out; return b.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); };
const q = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

(async () => {
  const firms = parse(readFileSync(src, "utf8")).filter((r) => r.tier === tier && r.canonical_name);
  if (!firms.length) { console.error(`no firm in ${src} with tier=${tier}`); process.exit(2); }
  const known = new Map<string, string>(); if (existsSync("docs/vc_funds/stage0/tier1_input_verified.csv")) for (const r of parse(readFileSync("docs/vc_funds/stage0/tier1_input_verified.csv", "utf8"))) known.set(r.canonical_name, r.website_final);
  console.log(`${firms.length} firm(s) of ${tier}`); const state = createSearchProviderState(); const rows: string[] = []; let ok = 0, i = 0;
  const work = async (r: Record<string, string>) => {
    const name = r.canonical_name; let cand = rankSites(name, (await webSearch(`${name} venture capital firm official website`, "website", state)).map((h) => ({ url: h.url, title: h.title })));
    if (!cand.length) cand = rankSites(name, (await webSearch(`${name} investors`, "website", state)).map((h) => ({ url: h.url, title: h.title })));
    let site = "", note = "no candidate in the search results";
    for (const c of cand.slice(0, 2)) { const res = await checkSite(name, c.url); if (!res.flags.length) { site = res.final ? `https://${new URL(res.final).hostname}` : c.url; note = "name and title on the page, same domain"; break; } note = `${c.url}: ${res.flags.join("; ")}`; }
    if (site) ok++;
    console.log(`${site ? "OK   " : "CHECK"} ${name} | ${site || cand[0]?.url || "-"} | ${site ? "" : note}`);
    rows[i++] = [name, "", r.type, r.tier, r.rounds, r.rounds_24m, r.rounds_12m, r.merged_aliases, site, site ? "ok" : "check", note, cand.slice(0, 3).map((c) => c.url).join(" | ")].map(q).join(",");
  };
  let next = 0; await Promise.all(Array.from({ length: 4 }, async () => { for (;;) { const k = next++; if (k >= firms.length) return; await work(firms[k]); } }));
  writeFileSync(outFile, "﻿" + ["canonical_name,website (to fill: the firm's own site),type (Aviv),tier,rounds,rounds_24m,rounds_12m,merged_aliases,website_final,site_check,site_check_note,candidates", ...rows].join("\n") + "\n");
  console.log(`\n${ok}/${firms.length} verified automatically · the ${firms.length - ok} others have an empty website_final: fill them in ${outFile}, or give me the file and I will\n→ ${outFile}`);
})();
