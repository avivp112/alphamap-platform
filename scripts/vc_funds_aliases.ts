#!/usr/bin/env node
/**
 * scripts/vc_funds_aliases.ts — a DRAFT fund_name_aliases from Aviv's decisions. Reads files, writes files; no database.
 *
 *   REVIEW=… QUEUE=… REMOVED=… NAMES=names.csv INPUT=funds_input.csv OUT=docs/vc_funds/stage0/alias_draft npx tsx scripts/vc_funds_aliases.ts
 *
 * Round counts are the SUM of the names' counts: a round that names two aliases of one fund is counted twice. Exact counts need Query D
 * (scripts/sql/vc_funds_stage0_rounds.sql) and scripts/vc_funds_queue_recompute.ts.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { investorKey, looksLikePlaceholder } from "../lib/funds/investorNames.ts";
import { parseReview, resolveAliases, type Assignment } from "../lib/funds/aliasDecisions.ts";
import { tierOf } from "../lib/funds/tiers.ts";

const P = (n: string, d?: string) => process.env[n] ?? d ?? "";
const OUT = P("OUT", "docs/vc_funds/stage0/alias_draft"); mkdirSync(OUT, { recursive: true });
const parse = (t: string): string[][] => { const out: string[][] = []; let row: string[] = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some(Boolean)) out.push(row); row = []; }
    else f += c; }
  if (f || row.length) { row.push(f); if (row.some(Boolean)) out.push(row); } return out; };
const table = (path: string) => { const [h, ...b] = parse(readFileSync(path, "utf8").replace(/^﻿/, "")); const at = (n: string) => h.map((x) => x.trim()).indexOf(n); return b.map((r) => (n: string) => r[at(n)] ?? ""); };
const csv = (rows: Record<string, unknown>[]) => rows.length ? "﻿" + [Object.keys(rows[0]).join(","), ...rows.map((r) => Object.values(r).map((v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(","))].join("\n") + "\n" : "";
const k = (s: string) => investorKey(s).exact_key;

// ── inputs ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const review = table(P("REVIEW")).map((r) => ({ name: r("name"), decision: r("decision"), candidate_decisions: r("candidate_decisions"), note: r("note") }));
const parsed = parseReview(review);
const assignments: Assignment[] = [...parsed.assignments];
const vehicleNames = new Set<string>();
if (P("DOMAIN") && existsSync(P("DOMAIN"))) for (const r of table(P("DOMAIN"))) { assignments.push({ alias: r("alias"), target: r("canonical"), source: "aviv_domain_decision", row: r("canonical"), uncertain: false, note: r("note") }); if (r("vehicle")) vehicleNames.add(k(r("alias"))); }
for (const r of table(P("REMOVED"))) assignments.push({ alias: r("name"), target: r("merge_into_on_list"), source: "queue_removed_on_list", row: r("name"), uncertain: false, note: "" });
const queue = table(P("QUEUE")).map((r) => ({ tier: r("tier"), canonical: r("canonical_name"), type: r("type"), rounds: +r("rounds"), led: +r("rounds_led"), r24: +r("rounds_24m"), r12: +r("rounds_12m"), merged: r("merged_aliases") }));
for (const q of queue) for (const a of q.merged.split(/\s;\s/).map((x) => x.trim()).filter(Boolean)) assignments.push({ alias: a, target: q.canonical, source: "queue_prioritized", row: q.canonical, uncertain: false, note: "" });

const names = new Map<string, { raw: string; rounds: number; led: number; r24: number; r12: number }>();
{ const rows = table(P("NAMES")); for (const r of rows) names.set(k(r("name")), { raw: r("name"), rounds: +r("rounds") || 0, led: +r("rounds_led") || 0, r24: +r("rounds_24m") || 0, r12: +r("rounds_12m") || 0 }); }
const listRec = new Map<string, { name: string; website: string; id: string }>();
const onList = new Set<string>(); if (P("INPUT") && existsSync(P("INPUT"))) for (const r of table(P("INPUT"))) { onList.add(k(r("name"))); listRec.set(k(r("name")), { name: r("name"), website: r("website"), id: r("legacy_investor_id") }); }

// ── resolve ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Aviv, 2026-11-28: two names that point at each other are ONE entity = the existing list record; the display name is the current brand, the other name is an alias.
const displayDecisions = P("DISPLAY") && existsSync(P("DISPLAY")) ? table(P("DISPLAY")).map((r) => ({ a: r("name_a"), b: r("name_b"), display: r("display_name"), note: r("note") })) : [];
const decided = new Set<string>(); for (const d of displayDecisions) { decided.add(k(d.a)); decided.add(k(d.b)); }
const resolved0 = resolveAliases(assignments.filter((a) => !(decided.has(k(a.alias)) && decided.has(k(a.target)))));
const decidedAliases = displayDecisions.flatMap((d) => { const other = k(d.a) === k(d.display) ? d.b : d.a; return [{ alias: other, target: d.display, source: "aviv_display_decision", row: d.display, uncertain: false, note: d.note } as Assignment]; });
const afterDecision = resolveAliases([...assignments.filter((a) => !(decided.has(k(a.alias)) && decided.has(k(a.target)))), ...decidedAliases]);
const merged = afterDecision.merged, uncertain = afterDecision.uncertain, contradictions = afterDecision.contradictions;
void resolved0;
const notes = new Map<string, string>(); for (const a of assignments) if (a.note && !notes.has(k(a.alias))) notes.set(k(a.alias), a.note);
const vehicle = (n: string) => vehicleNames.has(k(n)) || /\bfund\b/i.test(n) || /\b(surge|scout|leaders)\b/i.test(n);   // "Peak XV" is a name, not "fund 15"
const rowOf = new Map<string, Assignment>(); for (const a of assignments) if (!rowOf.has(k(a.alias))) rowOf.set(k(a.alias), a);
/** A name-change hint only where the note says "שם קודם", or where the alias goes somewhere OTHER than the row it sits on (Sequoia Capital India → Peak XV). */
const hint = (note: string, alias: string, final: string) => (/שם קודם/.test(note) || (/נפרדו|שינוי שם|פיצול|היום/.test(note) && rowOf.get(k(alias)) && k(rowOf.get(k(alias))!.row) !== k(final)) ? "name_change" : "");
const year = (note: string) => /20\d\d(?:-\d\d)?/.exec(note)?.[0] ?? "";
const aliasRows = merged.map((m) => { const note = notes.get(k(m.alias)) ?? m.notes[0] ?? ""; return {
  alias_name: m.alias, alias_exact_key: k(m.alias), canonical: m.final, status: "draft_confirmed", basis: "aviv_decision", sources: m.sources.join("+"),
  fund_vehicle_name: vehicle(m.alias) ? m.alias : "", name_change_hint: m.sources.includes("aviv_display_decision") ? "former_long_name_valid_to_to_confirm" : hint(note, m.alias, m.final), year_hint_from_note: hint(note, m.alias, m.final) ? year(note) : "", valid_to: "", alias_rounds_sum: names.get(k(m.alias))?.rounds ?? 0,
  alias_on_list_by_name: onList.has(k(m.alias)), canonical_on_list_by_name: onList.has(k(m.final)), note,
}; }).sort((a, b) => a.canonical.localeCompare(b.canonical) || b.alias_rounds_sum - a.alias_rounds_sum);
writeFileSync(`${OUT}/fund_name_aliases_draft.csv`, csv(aliasRows));
writeFileSync(`${OUT}/alias_uncertain.csv`, csv([
  ...uncertain.map((u) => ({ kind: "uncertain_same", a: u.alias, b: u.final, why: "same: … (לבדוק)", rounds_a: names.get(k(u.alias))?.rounds ?? 0, rounds_b: names.get(k(u.final))?.rounds ?? 0 })),
  ...parsed.check.map((c) => ({ kind: "לבדוק", a: c.a, b: c.b, why: c.why, rounds_a: names.get(k(c.a))?.rounds ?? 0, rounds_b: names.get(k(c.b))?.rounds ?? 0 })),
]));
writeFileSync(`${OUT}/alias_contradictions.csv`, csv(contradictions.map((c) => ({ kind: c.kind, alias: c.alias, targets: c.targets.join(" | "), detail: c.detail, rounds: names.get(k(c.alias))?.rounds ?? 0 }))));
writeFileSync(`${OUT}/separate_pairs.csv`, csv(parsed.separate.map((s) => ({ canonical: s.a, other_entity: s.b, rounds_other: names.get(k(s.b))?.rounds ?? 0 }))));
writeFileSync(`${OUT}/not_institution_and_split.csv`, csv([...new Set(parsed.notInstitution)].map((n) => ({ name: n, decision: "not_institution", rounds: names.get(k(n))?.rounds ?? 0 })).concat([...new Set(parsed.split)].map((n) => ({ name: n, decision: "split", rounds: names.get(k(n))?.rounds ?? 0 })))));

// The entity is ALWAYS the existing list record (its id, its history); the display name is the current brand (the canonical of the decisions). If a list record's name differs from the
// display name it is listed; if two list records map to one entity, or the current name is unclear, the list name stays and it is flagged for Aviv.
const entKeys = new Set<string>([...merged.map((m) => k(m.final)), ...queue.map((q) => k(q.canonical))]);
const link: Record<string, unknown>[] = [];
for (const key of entKeys) {
  const aliasKeys = merged.filter((m) => k(m.final) === key).map((m) => k(m.alias));
  const hits = [...new Set([key, ...aliasKeys].filter((x) => listRec.has(x)))];
  if (!hits.length) continue;
  const display = merged.find((m) => k(m.final) === key)?.final ?? queue.find((q) => k(q.canonical) === key)?.canonical ?? listRec.get(hits[0])!.name;
  const recs = hits.map((h) => listRec.get(h)!);
  const flag = recs.length > 1 ? "TWO_LIST_RECORDS_FOR_ONE_ENTITY" : recs[0].name === display ? "" : "list_name_differs_display_is_current_brand";
  link.push({ entity_display_name: display, list_record_name: recs.map((r2) => r2.name).join(" | "), list_record_id: recs.map((r2) => r2.id).join(" | "), website_from_list: recs.map((r2) => r2.website).join(" | "), flag, aliases_with_valid_to_to_confirm: recs.filter((r2) => r2.name !== display).map((r2) => r2.name).join(" | ") });
}
writeFileSync(`${OUT}/entity_list_link.csv`, csv(link));
// one domain = one entity (Aviv, 2026-11-28); independent regional funds with their OWN domain stay separate (Vertex). Pairs of list records that share a domain:
const hostOf2 = (u: string) => u.toLowerCase().trim().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
const byHost = new Map<string, Array<{ name: string; id: string }>>();
if (P("INPUT") && existsSync(P("INPUT"))) for (const r of table(P("INPUT"))) { const h = hostOf2(r("website")); if (!h) continue; byHost.set(h, [...(byHost.get(h) ?? []), { name: r("name"), id: r("legacy_investor_id") }]); }
const mergedKeys = new Map(merged.map((m) => [k(m.alias), m.final]));
writeFileSync(`${OUT}/duplicate_domains.csv`, csv([...byHost].filter(([, v]) => v.length > 1).map(([h, v]) => { const finals = new Set(v.map((x) => k(mergedKeys.get(k(x.name)) ?? x.name))); return { domain: h, list_records: v.map((x) => `${x.name} [${x.id.slice(0, 8)}]`).join(" + "), status: finals.size === 1 ? "merged_into_one_entity" : "NEEDS_AVIV: same domain, different names — one of the websites in the list may be wrong", entity: finals.size === 1 ? (mergedKeys.get(k(v[0].name)) ?? v[0].name) : "" }; })));
// class overrides: every name Aviv decided on is an institution unless he said otherwise; the five corrections he listed; Gaingels is a syndicate
const inst = new Set<string>(["General Atlantic", "Goldman Sachs", "Thoma Bravo", "Warburg Pincus", "QED Investors", "SV Angel"]);
for (const r of review) if (!/^not_institution/i.test(r.decision)) inst.add(r.name);
for (const q of queue) if (/^[123]_|^minimal_only$|^check_identity$/.test(q.tier)) inst.add(q.canonical);
for (const m of merged) { inst.add(m.alias); inst.add(m.final); }
const notInst = new Set<string>([...parsed.notInstitution, "Gaingels", "Capital", "Google (via executives)", ...queue.filter((q) => q.tier === "exclude").map((q) => q.canonical)]);
for (const n of notInst) inst.delete(n);
writeFileSync(`${OUT}/class_overrides.json`, JSON.stringify({ institution: [...inst].sort(), not_institution: [...notInst].sort() }, null, 1));
// parents (owner, 2026-11-28, item 6): linked, never merged
const PARENTS: Array<[string, string[]]> = [
  ["Google", ["GV", "Gradient Ventures", "Google for Startups"]], ["Nvidia", ["NVentures"]], ["Goldman Sachs", ["Goldman Sachs Asset Management"]], ["Bain Capital", ["Bain Capital Ventures"]],
  ["EQT", ["EQT Ventures"]], ["SoftBank Group", ["SoftBank Vision Fund", "SoftBank Ventures Asia"]], ["Microsoft", ["M12"]],
  ["Temasek", ["Vertex Ventures", "Vertex Ventures Israel", "Vertex Ventures US", "Vertex Ventures Southeast Asia & India"]],
];
writeFileSync(`${OUT}/parent_links.csv`, csv(PARENTS.flatMap(([parent, kids]) => kids.map((child) => ({ parent, child, relation: "investment_arm", rounds_child: names.get(k(child))?.rounds ?? 0 })))));

// ── canonical entities with the (approximate) rounds moved to each ────────────────────────────────────────────────
const byCanon = new Map<string, { aliases: string[]; rounds: number }>();
const canonKey = (n: string) => k(merged.find((m) => k(m.alias) === k(n))?.final ?? n);
for (const [key, v] of names) { if (looksLikePlaceholder(v.raw) || parsed.notInstitution.some((n) => k(n) === key)) continue; const c = canonKey(v.raw); const cur = byCanon.get(c) ?? { aliases: [], rounds: 0 }; cur.rounds += v.rounds; if (key !== c) cur.aliases.push(v.raw); byCanon.set(c, cur); }
const qByKey = new Map(queue.map((q) => [k(q.canonical), q]));
const inScope = new Set([...aliasRows.map((a) => k(a.canonical)), ...queue.map((q) => k(q.canonical))]);
const canonRows = [...byCanon].filter(([key]) => inScope.has(key)).map(([key, v]) => { const q = qByKey.get(key); return { canonical: names.get(key)?.raw ?? merged.find((m) => k(m.final) === key)?.final ?? key, aliases: v.aliases.length, rounds_sum_with_aliases: v.rounds, own_rounds: names.get(key)?.rounds ?? 0, on_list_by_name: onList.has(key), queue_tier: q?.tier ?? "", queue_type: q?.type ?? "", aliases_list: v.aliases.slice(0, 12).join(" | ") }; })
  .sort((a, b) => b.rounds_sum_with_aliases - a.rounds_sum_with_aliases);
writeFileSync(`${OUT}/canonical_entities.csv`, csv(canonRows));

// Tier check: his counts already include his merged_aliases; add the OTHER aliases of my table (an upper bound: a round naming two aliases is counted twice)
const tierRows: Record<string, unknown>[] = [];
for (const q of queue.filter((x) => /^[123]_/.test(x.tier) && x.canonical !== "Y Combinator")) {
  const had = new Set(q.merged.split(/\s;\s/).map((x) => k(x.trim())).filter(Boolean)); had.add(k(q.canonical));
  const extra = merged.filter((m) => k(m.final) === k(q.canonical) && !had.has(k(m.alias)));
  const add24 = extra.reduce((s2, m) => s2 + (names.get(k(m.alias))?.r24 ?? 0), 0), add12 = extra.reduce((s2, m) => s2 + (names.get(k(m.alias))?.r12 ?? 0), 0), addR = extra.reduce((s2, m) => s2 + (names.get(k(m.alias))?.rounds ?? 0), 0);
  if (!extra.length) continue;
  const t2 = tierOf(q.r24 + add24, q.r12 + add12);
  tierRows.push({ canonical: q.canonical, tier_now: q.tier, tier_upper_bound: t2, would_change: t2 !== q.tier, rounds_24m: q.r24, rounds_24m_added_upper_bound: add24, rounds_12m: q.r12, rounds_12m_added_upper_bound: add12, rounds_added_upper_bound: addR, extra_aliases: extra.map((m) => m.alias).join(" | ") });
}
writeFileSync(`${OUT}/tier_check.csv`, csv(tierRows));
// queue tier rule vs Aviv's file (sanity), and the entities whose tier would change if their aliases' rounds are summed
let ruleOk = 0, ruleBad: string[] = [];
for (const q of queue.filter((x) => /^[123]_/.test(x.tier))) { if (tierOf(q.r24, q.r12) === q.tier || q.canonical === "Y Combinator") ruleOk++; else ruleBad.push(`${q.canonical} (${q.tier} vs ${tierOf(q.r24, q.r12)})`); }
writeFileSync(`${OUT}/summary.json`, JSON.stringify({ aliases_draft: aliasRows.length, canonical_entities_with_aliases: new Set(aliasRows.map((a) => k(a.canonical))).size, uncertain: uncertain.length + parsed.check.length, contradictions: contradictions.length, separate_pairs: parsed.separate.length, not_institution: new Set(parsed.notInstitution).size, split: new Set(parsed.split).size, tier_rule_matches_queue: `${ruleOk}/${ruleOk + ruleBad.length}`, tier_rule_mismatches: ruleBad, tier_may_change: tierRows.filter((r) => r.would_change).map((r) => `${r.canonical}: ${r.tier_now} → ${r.tier_upper_bound}`) }, null, 1));
console.log(readFileSync(`${OUT}/summary.json`, "utf8"));
console.log(`entities linked to a list record: ${link.length} | flagged: ${link.filter((l) => l.flag).length}`);
console.log("top 30 canonical (sum of names' rounds):"); for (const c of canonRows.slice(0, 30)) console.log(`  ${String(c.rounds_sum_with_aliases).padStart(4)}  own ${String(c.own_rounds).padStart(4)}  +${c.aliases} aliases  ${c.canonical}`);
