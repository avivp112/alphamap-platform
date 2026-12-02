#!/usr/bin/env node
/**
 * scripts/search_yield.ts — which searches earn their cost (READS collected/batch_<N>/ only, free; owner, 2026-11-27).
 * Every source of a company carries the label of the search that found it (query_label; a page several searches return is kept once, under the first). Every value of the collected profile, funding and market
 * carries the source_id of its evidence. Per label: in how many companies it brought a source, how many sources, how many of them a value rests on, and how many values (and of which fields) — so a label that brings pages
 * nothing rests on shows as zero. A label is a candidate for a cut only when it is zero or very low in every batch given, and the owner decides (nothing here changes a search).
 *   BATCHES=10 npx tsx scripts/search_yield.ts            (BATCHES=9,10 when both have a collected folder)
 */
import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";
import { decode } from "../lib/enrichment/collectedStore.ts";
type Src = { source_id: string; url?: string; query_label?: string; provider?: string };
function citations(root: unknown): Array<{ id: string; field: string }> {
  const out: Array<{ id: string; field: string }> = [];
  const walk = (v: unknown, field: string) => {
    if (!v || typeof v !== "object") return;
    if (v instanceof Map) { for (const x of v.values()) walk(x, field); return; }
    if (Array.isArray(v)) { v.forEach((x) => walk(x, field)); return; }
    const o = v as Record<string, unknown>;
    if (typeof o.source_id === "string" && (o.value !== undefined || typeof o.evidence_quote === "string")) out.push({ id: o.source_id, field });
    for (const [k, x] of Object.entries(o)) walk(x, /^\d+$/.test(k) ? field : k);
  };
  walk(root, ""); return out;
}
const batches = (process.env.BATCHES ?? "10").split(",").map((x) => x.trim());
const by = new Map<string, { companies: Set<string>; sources: number; cited: number; values: number; fields: Map<string, number> }>();
let n = 0;
for (const b of batches) {
  const dir = join(process.env.COLLECTED_DIR ?? "collected", `batch_${b}`);
  if (!existsSync(dir)) { console.log(`batch ${b}: no ${dir}`); continue; }
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    let file: { collected: unknown }; try { file = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
    const c = decode(file.collected) as Record<string, unknown>;
    const sources = (c.allSources ?? []) as Src[], label = new Map(sources.map((s) => [s.source_id, s.query_label ?? s.provider ?? "(none)"]));
    const cites = citations({ profile: c.profile, funding: c.funding, market: c.market });
    n++;
    const perLabelCited = new Map<string, Set<string>>();
    for (const s of sources) { const l = label.get(s.source_id)!; const o = by.get(l) ?? { companies: new Set(), sources: 0, cited: 0, values: 0, fields: new Map() }; by.set(l, o); o.companies.add(`${b}/${f}`); o.sources++; }
    for (const ci of cites) { const l = label.get(ci.id); if (!l) continue; const o = by.get(l)!; o.values++; o.fields.set(ci.field || "?", (o.fields.get(ci.field || "?") ?? 0) + 1); (perLabelCited.get(l) ?? perLabelCited.set(l, new Set()).get(l)!).add(ci.id + "|" + f); }
    for (const [l, ids] of perLabelCited) by.get(l)!.cited += ids.size;
  }
}
console.log(`${n} companies. label: companies with a source · sources · sources a value rests on · values (by field)`);
const rows = [...by].sort((a, b) => a[1].values / Math.max(a[1].sources, 1) - b[1].values / Math.max(b[1].sources, 1));
for (const [l, o] of rows) console.log(`${l.padEnd(30)} ${String(o.companies.size).padStart(4)} · ${String(o.sources).padStart(5)} · ${String(o.cited).padStart(4)} · ${String(o.values).padStart(4)}  ${[...o.fields].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k}:${v}`).join(" ")}`);
const zero = rows.filter(([, o]) => o.values === 0);
console.log(`\nlabels no value rests on: ${zero.length ? zero.map(([l, o]) => `${l} (${o.sources} sources in ${o.companies.size} companies)`).join("; ") : "none"}`);
