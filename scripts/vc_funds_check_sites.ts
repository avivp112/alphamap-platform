#!/usr/bin/env node
/**
 * scripts/vc_funds_check_sites.ts — is each website valid, live and the firm's own? Run it where the internet is open (Cloud Shell), not in the Claude container.
 *   npx tsx scripts/vc_funds_check_sites.ts docs/vc_funds/stage0/tier1_input_template.csv      # a CSV with canonical_name (or name) and a column starting with "website"
 * Writes cache/vc_funds/site_check.csv and prints one line per firm. A flag is a question for a person, not a verdict (bot-blocking sites answer 403; JavaScript sites look thin).
 */
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { checkSite } from "../lib/funds/siteCheck.ts";

const file = process.argv[2];
if (!file) { console.error("usage: vc_funds_check_sites.ts <csv>"); process.exit(2); }
const parse = (t: string): string[][] => { const out: string[][] = []; let row: string[] = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; }
    else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); } return out; };
const [head, ...body] = parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
const ni = head.findIndex((h) => /^(canonical_name|name)$/.test(h.trim())), wi = head.findIndex((h) => h.trim().toLowerCase().startsWith("website"));
if (ni < 0 || wi < 0) { console.error("need a name column (canonical_name / name) and a website column"); process.exit(2); }
const rows = body.map((r) => ({ name: r[ni], url: (r[wi] ?? "").trim() })).filter((r) => r.name);
const run = async () => {
  const out: Awaited<ReturnType<typeof checkSite>>[] = []; const CONC = 6; let next = 0;
  await Promise.all(Array.from({ length: CONC }, async () => { for (;;) { const i = next++; if (i >= rows.length) return; const r = rows[i]; out[i] = r.url ? await checkSite(r.name, r.url) : { name: r.name, url: "", status: "ERR", final: "", title: "", words: 0, name_on_page: null, other_domain: false, parked: false, flags: ["no website given"] }; } }));
  mkdirSync("cache/vc_funds", { recursive: true });
  const q = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  writeFileSync("cache/vc_funds/site_check.csv", "﻿" + ["name,url,status,final_url,title,words,name_on_page,flags", ...out.map((r) => [r.name, r.url, r.status, r.final, r.title, r.words, r.name_on_page, r.flags.join("; ")].map(q).join(","))].join("\n") + "\n");
  for (const r of out) console.log(`${r.flags.length ? "CHECK" : "OK   "} ${r.name} | ${r.url} | ${r.title.slice(0, 50)} | ${r.flags.join("; ")}`);
  console.log(`\n${out.filter((r) => !r.flags.length).length}/${out.length} OK · written to cache/vc_funds/site_check.csv`);
};
run();
