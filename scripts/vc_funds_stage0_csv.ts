#!/usr/bin/env node
/**
 * scripts/vc_funds_stage0_csv.ts — stage 0 from the CSV of Query A (no database, no cost, writes nothing but files).
 *
 *   NAMES=names.csv INPUT=docs/vc_funds/funds_input.csv npx tsx scripts/vc_funds_stage0_csv.ts
 *
 * names.csv columns (Query A of scripts/sql/vc_funds_stage0_names.sql): name, rounds, startups, rounds_led, last_round, rounds_24m, rounds_12m.
 * Writes to cache/vc_funds/ (git-ignored):
 *   names_classified.csv   every name with its class: placeholder | angel_group | individual | possible_individual | institution_candidate
 *   candidate_pairs.csv    pairs for a human (same loose key, token prefix, typo, alias, initialism, fund of a firm) — nothing is merged
 *   review_top.csv         the TOP names (TOP=200) with their candidate partners: the manual pass
 *   list_coverage.csv      the list of Aviv: found in rounds by name (an ESTIMATE; a match needs the domain or full name + city)
 *   frequent_not_in_list.csv   institutions with >= MIN_ROUNDS rounds that are not on the list: the addition queue
 *   data_flags.csv         future dates, placeholder "leads", names that are really several names
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { investorKey, candidatePairs, looksLikePerson, looksLikeAngelGroup, looksLikePlaceholder, genericDescription } from "../lib/funds/investorNames.ts";

const NAMES = process.env.NAMES, INPUT = process.env.INPUT;
if (!NAMES || !existsSync(NAMES)) { console.error("NAMES=<names.csv> is required (the export of Query A)."); process.exit(2); }
const TOP = Number(process.env.TOP ?? 200), MIN_ROUNDS = Number(process.env.MIN_ROUNDS ?? 5), RARE = Number(process.env.RARE_ROUNDS ?? 3), PAIR_POOL = Number(process.env.PAIR_POOL ?? 1500);
const OUT = "cache/vc_funds"; mkdirSync(OUT, { recursive: true });

const parse = (t: string): string[][] => {
  const out: string[][] = []; let row: string[] = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; }
    else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); }
  return out;
};
const csv = (rows: Record<string, unknown>[]) => rows.length ? "﻿" + [Object.keys(rows[0]).join(","), ...rows.map((r) => Object.values(r).map((v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(","))].join("\n") + "\n" : "";
const table = (path: string) => { const [h, ...b] = parse(readFileSync(path, "utf8").replace(/^﻿/, "")); const at = (n: string) => h.map((x) => x.trim().toLowerCase()).indexOf(n); return { b, at }; };

const { b: nb, at: na } = table(NAMES);
const today = new Date().toISOString().slice(0, 10);
/** The export may write dates as dd/mm/yyyy (the SQL Editor's CSV does) or yyyy-mm-dd: both become yyyy-mm-dd; anything else is "". */
const isoDate = (s: string): string => { const t = (s ?? "").trim(); const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : ""; };
interface N { raw: string; rounds: number; startups: number; led: number; last: string; r24: number; r12: number }
const names: N[] = nb.map((r) => ({ raw: r[na("name")]?.trim() ?? "", rounds: +r[na("rounds")] || 0, startups: +r[na("startups")] || 0, led: +r[na("rounds_led")] || 0, last: isoDate(r[na("last_round")] ?? ""), r24: +r[na("rounds_24m")] || 0, r12: +r[na("rounds_12m")] || 0 })).filter((n) => n.raw);

// the list of Aviv (name-only estimate)
const listKeys = new Map<string, { name: string; website: string }>();
if (INPUT && existsSync(INPUT)) { const { b, at } = table(INPUT); for (const r of b) listKeys.set(investorKey(r[at("name")] ?? "").exact_key, { name: r[at("name")], website: r[at("website")] }); }

const OVERRIDES = process.env.OVERRIDES && existsSync(process.env.OVERRIDES) ? JSON.parse(readFileSync(process.env.OVERRIDES, "utf8")) as { institution: string[]; not_institution: string[] } : { institution: [], not_institution: [] };
const instKeys = new Set(OVERRIDES.institution.map((x) => investorKey(x).exact_key)), outKeys = new Set(OVERRIDES.not_institution.map((x) => investorKey(x).exact_key));
const classOf = (n: N): string => {
  const key = investorKey(n.raw).exact_key;
  if (outKeys.has(key)) return "not_institution";       // Aviv's decision wins over every heuristic
  if (instKeys.has(key)) return "institution_candidate";
  if (genericDescription(n.raw).generic) return "generic_description";   // links to no entity; a number in parentheses is kept as information
  if (looksLikePlaceholder(n.raw)) return "placeholder";
  if (looksLikeAngelGroup(n.raw)) return "angel_group";
  if (listKeys.has(investorKey(n.raw).exact_key) || !looksLikePerson(n.raw)) return "institution_candidate";
  return n.rounds <= RARE ? "individual" : "possible_individual";
};
const classified = names.map((n) => ({ name: n.raw, class: classOf(n), generic_count: genericDescription(n.raw).count ?? "", exact_key: investorKey(n.raw).exact_key, rounds: n.rounds, rounds_led: n.led, startups: n.startups, last_round: n.last, rounds_24m: n.r24, rounds_12m: n.r12, on_list_by_name: listKeys.has(investorKey(n.raw).exact_key) })).sort((a, b) => b.rounds - a.rounds);
writeFileSync(`${OUT}/names_classified.csv`, csv(classified));

const pool = classified.filter((c) => c.class !== "placeholder" && c.class !== "angel_group" && c.class !== "generic_description").slice(0, PAIR_POOL);   // individuals stay in the pool: "Andreesen Horowitz" looks like a person but is a typo of a firm
const pairs = candidatePairs(pool.map((p) => ({ raw: p.name, rounds: p.rounds })));
writeFileSync(`${OUT}/candidate_pairs.csv`, csv(pairs));

const partners = new Map<string, string[]>();
for (const p of pairs) { (partners.get(p.a) ?? partners.set(p.a, []).get(p.a)!).push(`${p.b} [${p.rounds_b}] (${p.reason})`); (partners.get(p.b) ?? partners.set(p.b, []).get(p.b)!).push(`${p.a} [${p.rounds_a}] (${p.reason})`); }
writeFileSync(`${OUT}/review_top.csv`, csv(classified.filter((c) => c.class !== "placeholder").slice(0, TOP).map((c, i) => ({ rank: i + 1, name: c.name, class: c.class, rounds: c.rounds, rounds_led: c.rounds_led, rounds_24m: c.rounds_24m, last_round: c.last_round, on_list_by_name: c.on_list_by_name, candidate_same_entity: (partners.get(c.name) ?? []).join(" ; "), decision: "" }))));

if (listKeys.size) {
  const byKey = new Map(classified.map((c) => [c.exact_key, c]));
  writeFileSync(`${OUT}/list_coverage.csv`, csv([...listKeys].map(([k, v]) => { const hit = byKey.get(k); return { name: v.name, website: v.website, status: hit ? "name_only_estimate" : "not_found_by_name", rounds: hit?.rounds ?? 0, rounds_led: hit?.rounds_led ?? 0, rounds_24m: hit?.rounds_24m ?? 0, last_round: hit?.last_round ?? "" }; })));
}
const unlisted = classified.filter((c) => c.class === "institution_candidate" && !c.on_list_by_name && c.rounds >= MIN_ROUNDS);
writeFileSync(`${OUT}/frequent_not_in_list.csv`, csv(unlisted));

const flags: Record<string, unknown>[] = [];
for (const n of names) {
  if (n.last > today) flags.push({ name: n.raw, flag: "last_round_in_the_future", detail: n.last });
  if (looksLikePlaceholder(n.raw) && n.led > 0) flags.push({ name: n.raw, flag: "placeholder_counted_as_lead", detail: `${n.led} of ${n.rounds} rounds` });
  if (/\b(and|&)\b.*\b(and|&)\b|;/.test(n.raw) && n.raw.length > 40) flags.push({ name: n.raw, flag: "maybe_several_names", detail: "" });
}
writeFileSync(`${OUT}/data_flags.csv`, csv(flags));

const cnt = (c: string) => classified.filter((x) => x.class === c).length;
const sum = (c: string) => classified.filter((x) => x.class === c).reduce((s, x) => s + x.rounds, 0);
console.log(`names: ${names.length} | placeholder ${cnt("placeholder")} (${sum("placeholder")} rounds) | angel_group ${cnt("angel_group")} | individual ${cnt("individual")} | possible_individual ${cnt("possible_individual")} | institution_candidate ${cnt("institution_candidate")}`);
console.log(`candidate pairs: ${pairs.length} | list: ${listKeys.size}${listKeys.size ? `, found by name ${[...listKeys.keys()].filter((k) => classified.some((c) => c.exact_key === k)).length}` : ""} | institutions with >= ${MIN_ROUNDS} rounds not on the list: ${unlisted.length} | flags: ${flags.length}\nwritten to ${OUT}/`);
