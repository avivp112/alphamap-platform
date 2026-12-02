#!/usr/bin/env node
/**
 * scripts/model_calls_by_step.ts — what the recorded model calls cost, by step (READS cache/model only, free; owner, 2026-11-27).
 * For each step (the tool a call forced): calls, input / cache-write / cache-read / output tokens, the cost at the rate card of lib/enrichment/models.ts (Haiku 5.5: input above 100K tokens costs five times as much),
 * how many calls were over 100K tokens and what they cost. Calls with no tool_use block are listed apart: the model, stop_reason, the kinds of block and the first words.
 *   HOURS=8 npx tsx scripts/model_calls_by_step.ts          (the files written in the last HOURS hours; default 8)
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { callCostUsd, promptTokens, LONG_PROMPT_TOKENS } from "../lib/enrichment/models.ts";
const dir = process.env.MODEL_RECORD_DIR ?? join("cache", "model"), since = Date.now() - Number(process.env.HOURS ?? 8) * 3600e3;
type Row = { n: number; inp: number; w: number; r: number; out: number; usd: number; long: number; longUsd: number; longTokens: number };
const by = new Map<string, Row>(), none: Array<{ model: string; stop: string; kinds: string; head: string; out: number; inp: number }> = [];
for (const f of readdirSync(dir)) {
  const p = join(dir, f); if (statSync(p).mtimeMs < since) continue;
  let m: any; try { m = JSON.parse(readFileSync(p, "utf8")); } catch { continue; }
  const u = m.usage ?? {}, use = { inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0 };
  const blocks: any[] = Array.isArray(m.content) ? m.content : [];
  const tool = blocks.find((b) => b.type === "tool_use")?.name ?? "(no tool)";
  const usd = callCostUsd(m.model ?? "claude-haiku-5-5", use), isLong = promptTokens(use) > LONG_PROMPT_TOKENS;
  const o = by.get(tool) ?? { n: 0, inp: 0, w: 0, r: 0, out: 0, usd: 0, long: 0, longUsd: 0, longTokens: 0 }; by.set(tool, o);
  o.n++; o.inp += use.inputTokens; o.w += use.cacheWriteTokens; o.r += use.cacheReadTokens; o.out += use.outputTokens; o.usd += usd;
  if (isLong) { o.long++; o.longUsd += usd; o.longTokens += promptTokens(use); }
  if (tool === "(no tool)") none.push({ model: m.model ?? "?", stop: m.stop_reason ?? "?", kinds: blocks.map((b) => b.type).join("+") || "(empty)", head: String(blocks.find((b) => b.type === "text")?.text ?? "").replace(/\s+/g, " ").slice(0, 90), out: use.outputTokens, inp: promptTokens(use) });
}
let total = 0; for (const o of by.values()) total += o.usd;
console.log(`step                               calls     input   cache-wr   cache-rd     output      cost   share  >100K calls (cost)`);
for (const [k, o] of [...by].sort((a, b) => b[1].usd - a[1].usd)) console.log(`${k.padEnd(32)} ${String(o.n).padStart(7)} ${String(o.inp).padStart(9)} ${String(o.w).padStart(10)} ${String(o.r).padStart(10)} ${String(o.out).padStart(10)} ${("$" + o.usd.toFixed(2)).padStart(9)} ${((100 * o.usd) / (total || 1)).toFixed(0).padStart(5)}%  ${o.long} ($${o.longUsd.toFixed(2)})`);
console.log(`TOTAL $${total.toFixed(2)}`);
if (none.length) {
  const g = new Map<string, number>(); for (const x of none) { const k = `${x.model} · stop=${x.stop} · blocks=${x.kinds}`; g.set(k, (g.get(k) ?? 0) + 1); }
  console.log(`\n(no tool) calls, grouped:`); for (const [k, n] of [...g].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)} × ${k}`);
  console.log(`first 8 by output size:`); for (const x of none.sort((a, b) => b.out - a.out).slice(0, 8)) console.log(`  out ${x.out} · prompt ${x.inp} · "${x.head}"`);
}
