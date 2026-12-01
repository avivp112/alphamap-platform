#!/usr/bin/env node
/**
 * scripts/prefix_cap_check.ts — what a cap on the shared extraction prompt would cut, and whether a written value rests on what it cuts (READS collected/batch_<N>/ only, free; owner, 2026-11-27, before any code).
 * Haiku 5.5 bills a prompt over 100K tokens at five times the price (models.ts), and the profile / funding / market calls share one prompt: the labeled sources S# (search results) and W# (website pages) as the run
 * formatted them (formatSourcesForPrompt). For each company whose prompt is estimated over CUT_ABOVE tokens, the sources are ranked (the company's own home, about, team, press and contact pages first; legal pages; allowed press;
 * aggregator snippets; the rest — the biggest of the weakest tier goes first) and cut until the estimate is under TARGET. Printed: the pages that would go, and every value of the company (profile, funding, market) whose
 * evidence is one of them. Nothing is written, nothing is called.
 *   BATCH=10 CUT_ABOVE=100000 TARGET=90000 CHARS_PER_TOKEN=3.5 npx tsx scripts/prefix_cap_check.ts
 * The tokens are an estimate (characters ÷ CHARS_PER_TOKEN, plus TOOLS_TOKENS for the three tool definitions): the line "companies over …" is printed for three ratios, so the one that gives the 12 long calls the run's cost report showed can be chosen.
 */
import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";
import { decode } from "../lib/enrichment/collectedStore.ts";
const BATCH = process.env.BATCH ?? "10", dir = join(process.env.COLLECTED_DIR ?? "collected", `batch_${BATCH}`);
const CUT_ABOVE = Number(process.env.CUT_ABOVE ?? 100_000), TARGET = Number(process.env.TARGET ?? 90_000), CPT = Number(process.env.CHARS_PER_TOKEN ?? 3.5), TOOLS = Number(process.env.TOOLS_TOKENS ?? 6000);
type Src = { source_id: string; url: string; title?: string; content?: string; prompt_content?: string; source_type?: string; query_label?: string };
// Tokens: Latin text at CHARS_PER_TOKEN characters a token; a character of another script (Han, Kana, Hangul, Cyrillic, Arabic, Hebrew, Thai, Devanagari) is about one token (2026-11-27: the estimate said no company was over 100K while the
// run's cost report showed 12 profile calls over it; pages in /jp/ and /ar/ weigh far more than their length).
const NON_LATIN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}]/gu;
const NON_LATIN_PER_TOKEN = Number(process.env.NON_LATIN_CHARS_PER_TOKEN ?? 1);
let CPT_NOW = 0;
function tokensOf(s: Src, cpt: number): number {
  const text = `${s.url ?? ""} ${s.title ?? ""} ${s.prompt_content ?? s.content ?? ""}`;
  const other = (text.match(NON_LATIN) ?? []).length;
  return (text.length - other + 12) / cpt + other / NON_LATIN_PER_TOKEN;
}
const chars = (s: Src) => tokensOf(s, 1) * 0 + tokensOf(s, CPT_NOW || CPT) * (CPT_NOW || CPT);   // kept in "characters" units so the rest reads as before
const KEEP_PATH = /\/(?:about|about-us|team|our-team|company|press|news|newsroom|media|contact|contact-us|investors?|leadership|management)(?:\/|$)/i;
const LEGAL_PATH = /\/(?:impressum|imprint|legal|terms|privacy|datenschutz|cookies?)(?:\/|$|-)/i;
function tier(s: Src): number {   // the lower, the longer it stays
  let path = ""; try { path = new URL(s.url).pathname; } catch { /* */ }
  if (s.source_type === "company_site") return path === "/" || path === "" ? 0 : KEEP_PATH.test(path) ? 1 : LEGAL_PATH.test(path) ? 3 : 2;
  if (s.source_type === "aggregator_snippet") return 5;
  return /^(press_release|news|tier[1-3])/.test(String(s.source_type)) ? 4 : 4.5;
}
function citations(root: unknown): Array<{ id: string; path: string }> {
  const out: Array<{ id: string; path: string }> = [];
  const walk = (v: unknown, path: string) => {
    if (!v || typeof v !== "object") return;
    if (v instanceof Map) { for (const [k, x] of v) walk(x, `${path}[${String(k)}]`); return; }
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    const o = v as Record<string, unknown>;
    if (typeof o.source_id === "string" && o.value !== undefined) out.push({ id: o.source_id, path });
    else if (typeof o.source_id === "string" && typeof o.evidence_quote === "string") out.push({ id: o.source_id, path });
    for (const [k, x] of Object.entries(o)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(root, ""); return out;
}
if (!existsSync(dir)) { console.log(`no ${dir}`); process.exit(0); }
const rows: Array<{ id: string; name: string; est: number; sources: Src[]; c: Record<string, unknown> }> = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
  let file: { collected: unknown }; try { file = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
  const c = decode(file.collected) as Record<string, unknown>;
  const all = ((c.allSources ?? []) as Src[]);
  const prefix = all.filter((s) => /^[SW]\d+$/.test(s.source_id));
  rows.push({ id: f.replace(/\.json$/, ""), name: `${String(c.domain ?? "?")} (${f.replace(/\.json$/, "").slice(0, 8)})`, est: prefix.reduce((n, s) => n + chars(s), 0) / CPT + TOOLS, sources: prefix, c });
}
console.log(`batch ${BATCH}: ${rows.length} collected companies; estimated prompt tokens (chars ÷ ${CPT} + ${TOOLS}): median ${Math.round([...rows].sort((a, b) => a.est - b.est)[Math.floor(rows.length / 2)]?.est ?? 0)}, largest ${Math.round(Math.max(0, ...rows.map((r) => r.est)))}`);
for (const r of [3.0, 3.5, 4.0]) console.log(`  companies over ${CUT_ABOVE} at ${r} characters a token: ${rows.filter((x) => x.sources.reduce((n, s) => n + tokensOf(s, r), 0) + TOOLS > CUT_ABOVE).length}`);
console.log(`  other scripts counted at ${NON_LATIN_PER_TOKEN} character a token; pages with other scripts: ${rows.filter((x) => x.sources.some((s) => (`${s.prompt_content ?? s.content ?? ""}`.match(NON_LATIN) ?? []).length > 500)).length} companies`);
let totalCut = 0, affected = 0, valuesOnCut = 0;
for (const r of rows.filter((x) => x.est > CUT_ABOVE).sort((a, b) => b.est - a.est)) {
  const ranked = [...r.sources].sort((a, b) => tier(b) - tier(a) || chars(b) - chars(a));   // the first of these goes first
  const cut: Src[] = []; let est = r.est;
  for (const s of ranked) { if (est <= TARGET) break; if (tier(s) === 0) continue; cut.push(s); est -= chars(s) / CPT; }
  const cutIds = new Set(cut.map((s) => s.source_id));
  const cites = citations({ profile: r.c.profile, funding: r.c.funding, market: r.c.market }).filter((x) => cutIds.has(x.id));
  affected++; totalCut += cut.length; valuesOnCut += cites.length;
  console.log(`\n${r.name}: ~${Math.round(r.est)} tokens, ${r.sources.length} sources → cut ${cut.length} (to ~${Math.round(est)}${est > TARGET ? " — still over the target: only the home page is left to cut" : ""})`);
  for (const s of cut) console.log(`   − [${s.source_id}] tier ${tier(s)} · ${Math.round(chars(s) / CPT)} tok · ${s.url.slice(0, 100)}`);
  console.log(cites.length ? `   ⚠ values resting on a cut source: ${cites.map((x) => `${x.path} ← ${x.id}`).slice(0, 12).join(" · ")}` : "   no value rests on a cut source");
}
console.log(`\n${affected} companies would be cut, ${totalCut} sources in all, ${valuesOnCut} values rest on them.`);
