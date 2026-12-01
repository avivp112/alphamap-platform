#!/usr/bin/env node
/**
 * scripts/search_by_kind.ts — the searches a company's per-company cache holds (cache/enrich_v2/<id>.json), by kind, for the companies of two batches (READS only, free; owner, 2026-11-27: Serper per company, batch 10 against batch 9).
 * The companies of a batch are the files collected/batch_<N>/<id>.json. Every search a run makes is kept in the company's cache under "serper:<query>", "serper_news:<query>", "jina_search:<query>", "tavily:<query>"; the kind is read from the
 * query's own words (the templates of collect.ts, deepDive.ts, hints.ts, localSearch.ts). Also: the day each entry was saved (an entry saved before the batch's own day was made by an earlier run, and cost this batch nothing).
 *   BATCHES=9,10 npx tsx scripts/search_by_kind.ts
 */
import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";
import { LOCAL_TERMS } from "../lib/enrichment/localSearch.ts";
const batches = (process.env.BATCHES ?? "9,10").split(",").map((x) => x.trim());
const localTerms = new Set(Object.values(LOCAL_TERMS).flatMap((t) => Object.values(t)).map((x) => x.toLowerCase()));
function kindOf(prefix: string, q: string): string {
  const s = q.trim(), low = s.toLowerCase();
  if (prefix === "serper_news") return / news$/.test(low) ? "news (fixed)" : "news (deep dive / other)";
  if (/site:linkedin\.com\/in/.test(low)) return "linkedin person";
  if (/^"about .+" /.test(low)) return "press 'About'";
  if (/site:sec\.gov|\sraises\s"|"\s*funding round$/.test(low) && /"/.test(s) && !/"funding round"$/.test(low)) return "round hints";
  if (/\sraises$/.test(low)) return "fixed: raises";
  if (/"funding round"$/.test(low)) return "fixed: funding_round";
  if (/"founded by"$/.test(low)) return "fixed: founded_by";
  if (/"headquartered in" or "based in"/.test(low)) return "fixed: headquarters";
  for (const t of localTerms) if (t && low.endsWith(t)) return "local language";
  if (/ acquired( by)?$/.test(low) || /acquired/.test(low)) return "acquisition";
  if (/seed round raised|pre-seed or angel|"series a" portfolio|site:linkedin\.com\/company|site:crunchbase|"co-founded"|employees team size|"founded in" or|competes with|competitors include|competitor$|announces or launches|press release announcement|patent/.test(low)) return "deep dive";
  if (/ founded \d{4}$/.test(low) || /headquartered or "based in"|-based"$/.test(low)) return "profile hints";
  return "other";
}
const dir = process.env.SEARCH_CACHE_DIR ?? join("cache", "enrich_v2");
for (const b of batches) {
  const cd = join("collected", `batch_${b}`);
  if (!existsSync(cd)) { console.log(`\nbatch ${b}: no ${cd}`); continue; }
  const ids = readdirSync(cd).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));
  const counts = new Map<string, number>(), days = new Map<string, number>(), other: string[] = [];
  let withCache = 0, entries = 0;
  for (const id of ids) {
    const f = join(dir, `${id}.json`); if (!existsSync(f)) continue;
    let data: Record<string, { savedAt?: string }>; try { data = JSON.parse(readFileSync(f, "utf8")); } catch { continue; }
    withCache++;
    for (const [k, v] of Object.entries(data)) {
      const m = k.match(/^(serper_news|serper|jina_search|tavily):(.*)$/s); if (!m) continue;
      entries++;
      const kind = `${m[1] === "serper_news" ? "" : m[1] + " · "}${kindOf(m[1], m[2])}`.replace(/^serper · /, "");
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      const day = (v.savedAt ?? "?").slice(0, 10); days.set(day, (days.get(day) ?? 0) + 1);
      if (/other$/.test(kind) && other.length < 6) other.push(m[2].slice(0, 110));
    }
  }
  console.log(`\nbatch ${b}: ${ids.length} companies with a collected file, ${withCache} with a search cache, ${entries} searches in them → ${(entries / Math.max(withCache, 1)).toFixed(1)} a company`);
  for (const [k, n] of [...counts].sort((a, c) => c[1] - a[1])) console.log(`  ${k.padEnd(34)} ${String(n).padStart(6)}  ${(n / Math.max(withCache, 1)).toFixed(2)} a company`);
  console.log(`  saved on (day: searches): ${[...days].sort().map(([d, n]) => `${d}: ${n}`).join(" · ")}`);
  if (other.length) console.log(`  examples of "other": ${other.join(" | ")}`);
}
