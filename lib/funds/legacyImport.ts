/**
 * lib/funds/legacyImport.ts — the old directory (table `investors`, 558 list records) brought into the funds tables as MINIMAL firms, so that every page works on one entity (owner, 2026-12-02). Pure.
 * What is taken: the name, the website and the id of the old record (for the watchlist, the SEC filings, the tier) — all of them from Aviv's own list (source_type 'manual').
 * What is NOT taken: the old description, headquarters, fund size and the like: they are unverified (no source, no quote) and are never shown as facts. One domain = one entity: two list records
 * with the same website (Headline Asia + Headline Israel) become one firm with two ids. A record that is already a firm (by id, or by domain) is only linked, never duplicated.
 */
import { investorKey } from "./investorNames.ts";
import { registrableDomain } from "./domain.ts";

export interface LegacyRow { id: string; name: string; website: string | null; firm_type?: string | null }
export interface ExistingFirm { id: string; name: string; website: string | null; legacy_investor_ids: string[] | null }
export interface NewFirm { name: string; website: string | null; legacy_investor_ids: string[]; investor_type: string | null; note: string; merged_names: string[] }
export interface LinkExisting { firm_id: string; firm_name: string; add_ids: string[]; basis: "domain" | "name" }
export interface PossibleDuplicate { name: string; ids: string[]; of: string; reason: string }
export interface LegacyPlan { create: NewFirm[]; link: LinkExisting[]; skipped: Array<{ id: string; name: string; reason: string }>; groups: Array<{ name: string; ids: string[]; names: string[] }>; possibleDuplicates: PossibleDuplicate[] }

const TYPES = new Set(["vc", "pe", "growth"]);
const domainOf = (w: string | null | undefined): string => { const t = (w ?? "").trim(); if (!t) return ""; try { return registrableDomain(t); } catch { return ""; } };
const nameKey = (n: string): string => investorKey(n).exact_key;

export interface EntityGroup { canonical: string; aliases: string[] }
export interface ImportOptions {
  keepSeparate?: string[]; notInstitutions?: string[]; holdBack?: string[];
  /** The entities of stage 0 (a name and its aliases): list records of one entity are ONE firm. */
  entities?: EntityGroup[];
  /** Firms already planned or written elsewhere (the three enriched lists and their aliases): an old record that is one of them is not created again. */
  planned?: EntityGroup[];
  /** Names the owner confirmed are NOT duplicates, whatever the checks say. */
  createAnyway?: string[];
}
export function planLegacyImport(legacy: LegacyRow[], existing: ExistingFirm[], opts: ImportOptions = {}): LegacyPlan {
  const hold = new Set((opts.holdBack ?? []).map((x) => x.trim().toLowerCase())), apart = new Set((opts.keepSeparate ?? []).map((x) => x.trim().toLowerCase())), out = new Set((opts.notInstitutions ?? []).map((x) => x.trim().toLowerCase()));
  const plan: LegacyPlan = { create: [], link: [], skipped: [], groups: [], possibleDuplicates: [] };
  const haveId = new Set(existing.flatMap((f) => f.legacy_investor_ids ?? []));
  const byDomain = new Map<string, ExistingFirm>(), byName = new Map<string, ExistingFirm>();
  for (const f of existing) { const d = domainOf(f.website); if (d && !byDomain.has(d)) byDomain.set(d, f); byName.set(nameKey(f.name), f); }

  // the stage-0 entities: a name and every alias of it are ONE entity; the planned firms (the lists already enriched) are known too
  const canonOf = new Map<string, string>(), plannedOf = new Map<string, string>(), plannedLoose = new Map<string, string>(), anyway = new Set((opts.createAnyway ?? []).map((x) => nameKey(x)));
  for (const e of opts.entities ?? []) for (const n of [e.canonical, ...e.aliases]) canonOf.set(nameKey(n), e.canonical);
  for (const e of opts.planned ?? []) for (const n of [e.canonical, ...e.aliases]) { plannedOf.set(nameKey(n), e.canonical); plannedLoose.set(investorKey(n).loose_key, e.canonical); }
  for (const f of existing) { plannedOf.set(nameKey(f.name), f.name); plannedLoose.set(investorKey(f.name).loose_key, f.name); }
  // one domain = one entity: the records of the same registrable domain are one group
  const groups = new Map<string, LegacyRow[]>();
  for (let r of legacy) {
    if (!r.name?.trim()) { plan.skipped.push({ id: r.id, name: r.name ?? "", reason: "no name" }); continue; }
    if (out.has(r.name.trim().toLowerCase())) { plan.skipped.push({ id: r.id, name: r.name, reason: "not an institution (owner's classification)" }); continue; }
    if (hold.has(r.name.trim().toLowerCase())) { plan.skipped.push({ id: r.id, name: r.name, reason: "candidate: the entity is not decided (owner); it stays in the rounds under its name" }); continue; }
    if (haveId.has(r.id)) { plan.skipped.push({ id: r.id, name: r.name, reason: "already linked to a firm" }); continue; }
    // a record the owner keeps apart (its website is the other firm's): its own firm, with NO website (the domain belongs to the other)
    const own = apart.has(r.name.trim().toLowerCase()), d = own ? "" : domainOf(r.website), canon = own ? undefined : canonOf.get(nameKey(r.name));
    const key = canon ? `c:${nameKey(canon)}` : d ? `d:${d}` : `n:${nameKey(r.name)}${own ? ":" + r.id : ""}`;
    if (own) r = { ...r, website: null };
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const linkOf = new Map<string, LinkExisting>();
  for (const [key, rows] of groups) {
    const ids = rows.map((r) => r.id), names = rows.map((r) => r.name);
    const d = key.startsWith("d:") ? key.slice(2) : "", hit = (d && byDomain.get(d)) || names.map((n) => byName.get(nameKey(n))).find(Boolean);
    if (hit) { const l = linkOf.get(hit.id) ?? { firm_id: hit.id, firm_name: hit.name, add_ids: [], basis: d && byDomain.get(d) ? "domain" as const : "name" as const }; l.add_ids.push(...ids); linkOf.set(hit.id, l); continue; }
    // an entity the owner's lists already hold (planned or written): not created again
    const entityName = key.startsWith("c:") ? [...canonOf.values()].find((c) => `c:${nameKey(c)}` === key) : undefined;
    const plannedHit = [entityName, ...names].filter(Boolean).map((n) => plannedOf.get(nameKey(n as string))).find(Boolean);
    const existingHit = plannedHit ? existing.find((f) => nameKey(f.name) === nameKey(plannedHit as string)) : undefined;
    if (existingHit) { const l = linkOf.get(existingHit.id) ?? { firm_id: existingHit.id, firm_name: existingHit.name, add_ids: [], basis: "name" as const }; l.add_ids.push(...ids); linkOf.set(existingHit.id, l); continue; }   // an alias of a firm that is already written: its old id is linked to it
    if (plannedHit && !anyway.has(nameKey(names[0]))) { for (const r of rows) plan.skipped.push({ id: r.id, name: r.name, reason: `the same entity as "${plannedHit}", which is in the enriched lists` }); continue; }
    const looseHit = !anyway.has(nameKey(names[0])) && names.map((n) => plannedLoose.get(investorKey(n).loose_key)).find(Boolean);
    if (looseHit) { plan.possibleDuplicates.push({ name: names[0], ids, of: looseHit, reason: "the name differs only in generic words (Capital / Ventures / Partners …)" }); for (const r of rows) plan.skipped.push({ id: r.id, name: r.name, reason: `possible duplicate of "${looseHit}": to confirm` }); continue; }
    // the group's name: the shortest (Headline Asia / Headline Israel → "Headline" only if one record is that; otherwise the first, for a person to confirm)
    const name = entityName ?? [...names].sort((a, b) => a.length - b.length || a.localeCompare(b))[0], types = rows.map((r) => (r.firm_type ?? "").toLowerCase()).filter((t) => TYPES.has(t));
    plan.create.push({ name, website: rows.find((r) => r.website?.trim())?.website?.trim() ?? null, legacy_investor_ids: ids, investor_type: types[0] ?? null, merged_names: names, note: rows.length > 1 ? "two or more list records with one domain: one firm; the name to confirm" : "" });
    if (rows.length > 1) plan.groups.push({ name, ids, names });
  }
  // two NEW firms that differ only in generic words ("Accel" / "Accel Partners" on different websites): the first is created, the others wait for a person
  const seenLoose = new Map<string, NewFirm>(), keep: NewFirm[] = [];
  for (const c of plan.create.sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))) { const lk = investorKey(c.name).loose_key, first = seenLoose.get(lk);
    if (first && !anyway.has(nameKey(c.name))) { plan.possibleDuplicates.push({ name: c.name, ids: c.legacy_investor_ids, of: first.name, reason: "two new firms that differ only in generic words" }); for (const id of c.legacy_investor_ids) plan.skipped.push({ id, name: c.name, reason: `possible duplicate of "${first.name}": to confirm` }); continue; }
    seenLoose.set(lk, c); keep.push(c); }
  plan.create = keep;
  plan.link = [...linkOf.values()];
  plan.create.sort((a, b) => a.name.localeCompare(b.name));
  return plan;
}
