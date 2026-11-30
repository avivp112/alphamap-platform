#!/usr/bin/env node
/**
 * scripts/vc_funds_queue_recompute.ts — exact round counts per canonical entity AFTER the aliases are merged (Query D → rounds_names.csv).
 *   ROUNDS=rounds_names.csv ALIASES=docs/vc_funds/stage0/alias_draft/fund_name_aliases_draft.csv QUEUE=docs/vc_funds/stage0/decisions/queue_prioritized.csv npx tsx scripts/vc_funds_queue_recompute.ts
 * A round counts ONCE per canonical (distinct round id). Only equity rounds count toward activity (debt and not-capital are not rounds: owner rule). Writes
 * cache/vc_funds/queue_recomputed.csv: per entity rounds / led / startups / rounds_24m / rounds_12m / last_round / tier now / tier recomputed / changed.
 */
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { investorKey } from "../lib/funds/investorNames.ts";
import { tierOf, QUEUE_MIN_ROUNDS } from "../lib/funds/tiers.ts";

const parse = (t: string): string[][] => { const out: string[][] = []; let row: string[] = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; }
    else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); } return out; };
const table = (path: string) => { const [h, ...b] = parse(readFileSync(path, "utf8").replace(/^﻿/, "")); const at = (n: string) => h.map((x) => x.trim()).indexOf(n); return b.map((r) => (n: string) => r[at(n)] ?? ""); };
const isoDate = (s: string): string => { const t = (s ?? "").trim(); const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : ""; };
const k = (s: string) => investorKey(s).exact_key;
const csv = (rows: Record<string, unknown>[]) => rows.length ? "﻿" + [Object.keys(rows[0]).join(","), ...rows.map((r) => Object.values(r).map((v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(","))].join("\n") + "\n" : "";

const alias = new Map<string, string>(); for (const r of table(process.env.ALIASES!)) alias.set(r("alias_exact_key"), r("canonical"));
const queue = table(process.env.QUEUE!).map((r) => ({ tier: r("tier"), canonical: r("canonical_name"), rounds: +r("rounds") })); const qTier = new Map(queue.map((q) => [k(q.canonical), q.tier]));
const today = new Date(); const d24 = new Date(today); d24.setMonth(d24.getMonth() - 24); const d12 = new Date(today); d12.setMonth(d12.getMonth() - 12);
const c24 = d24.toISOString().slice(0, 10), c12 = d12.toISOString().slice(0, 10);
const ent = new Map<string, { name: string; rounds: Set<string>; led: Set<string>; startups: Set<string>; r24: Set<string>; r12: Set<string>; last: string }>();
for (const r of table(process.env.ROUNDS!)) {
  if (r("capital_type") && r("capital_type") !== "equity") continue;
  const canon = alias.get(k(r("name"))) ?? r("name"), key = k(canon);
  const e = ent.get(key) ?? { name: canon, rounds: new Set(), led: new Set(), startups: new Set(), r24: new Set(), r12: new Set(), last: "" };
  const id = r("round_id"), d = isoDate(r("announcement_date"));
  e.rounds.add(id); e.startups.add(r("startup_id")); if (r("is_lead") === "true" || r("is_lead") === "t") e.led.add(id);
  if (d) { if (d > e.last) e.last = d; if (d >= c24) e.r24.add(id); if (d >= c12) e.r12.add(id); }
  ent.set(key, e);
}
const rows = [...ent].filter(([, e]) => e.rounds.size >= QUEUE_MIN_ROUNDS || qTier.has(k(e.name))).map(([key, e]) => { const t = tierOf(e.r24.size, e.r12.size); const now = qTier.get(key) ?? ""; return { canonical: e.name, rounds: e.rounds.size, rounds_led: e.led.size, startups: e.startups.size, rounds_24m: e.r24.size, rounds_12m: e.r12.size, last_round: e.last, tier_in_queue: now, tier_recomputed: /^[123]_/.test(now) || !now ? t : now, changed: /^[123]_/.test(now) && t !== now }; }).sort((a, b) => b.rounds_24m - a.rounds_24m);
mkdirSync("cache/vc_funds", { recursive: true }); writeFileSync("cache/vc_funds/queue_recomputed.csv", csv(rows));
console.log(`entities: ${rows.length} | tier changes vs Aviv's queue: ${rows.filter((r) => r.changed).length}`);
for (const r of rows.filter((x) => x.changed).slice(0, 30)) console.log(`  ${r.canonical}: ${r.tier_in_queue} → ${r.tier_recomputed} (24m ${r.rounds_24m}, 12m ${r.rounds_12m})`);
