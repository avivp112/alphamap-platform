/**
 * lib/funds/writePlan.ts — from approved dry-run reports to what is written (stage 2 write). Pure: no database, no model, no network.
 * Principles: P9 (write what was judged: the rows of the approved reports, nothing re-extracted), P1 (every value keeps its source and verbatim quote in fund_provenance),
 * P8 (the description and the senior-investor count are computed, listed as such). The type of firm is Aviv's, never the site's.
 *
 * Layers: several approved reports can stand for one firm (a full run, then a run for one field only). For each firm and each GROUP of fields the rows of the LAST layer that has
 * accepted rows of that group win; a layer that found nothing for a group never erases an earlier one.
 */
import { describeFirm } from "./describe.ts";
import { seniorCount, type Seniority } from "./partners.ts";
import { normCountry, basedInPlaces } from "./country.ts";
import { STAGE_ORDER } from "./stages.ts";

export type Row = Record<string, string>;
export interface Layer { label: string; rows: Row[] }

export const GROUPS: Record<string, string[]> = {
  identity: ["investor_type", "founded_year", "origin_year", "stage_band", "does_buyout", "stages", "sectors", "geographies", "check_size", "aum", "accepts_pitches", "general_contact", "headquarters", "self_description", "self_thesis"],
  people: ["partner"], offices: ["office"], thesis: ["thesis_point"], portfolio: ["portfolio"],
};
const groupOf = (field: string): string | undefined => Object.keys(GROUPS).find((g) => GROUPS[g].includes(field));

/** Groups that are LISTS (people, offices, portfolio): each layer finds a part of the list, and everything found has its own source and quote, so the layers are UNITED (by name), never "the last one wins".
 *  Everything else (a founding year, the stages, the thesis points) is one value or one set: the last layer that has it wins. */
const UNION_KEY: Record<string, (r: Row) => string> = {
  people: (r) => (r.value.split(" — ")[0] ?? "").trim().toLowerCase().replace(/\s+/g, " "), offices: (r) => r.value.trim().toLowerCase(), portfolio: (r) => r.value.trim().toLowerCase(),
};
const known = (r: Row) => !/seniority=unknown/.test(r.extra ?? "");

/** The accepted rows of each firm, per group, merged over the layers (in order). */
export function mergeLayers(layers: Layer[]): Map<string, { rows: Row[]; from: Record<string, string> }> {
  const out = new Map<string, { rows: Row[]; from: Record<string, string> }>();
  for (const layer of layers) {
    const byFirm = new Map<string, Map<string, Row[]>>();
    for (const r of layer.rows) { if (r.status !== "accepted") continue; const g = groupOf(r.field); if (!g) continue; const m = byFirm.get(r.firm) ?? new Map(); m.set(g, [...(m.get(g) ?? []), r]); byFirm.set(r.firm, m); }
    for (const [firm, groups] of byFirm) {
      const cur = out.get(firm) ?? { rows: [], from: {} };
      for (const [g, rows] of groups) {
        const fresh = rows.map((r) => ({ ...r, layer: layer.label }));
        const keyOf = UNION_KEY[g];
        if (!keyOf && g === "identity") { const fields = new Set(fresh.map((x) => x.field)); cur.rows = cur.rows.filter((x) => !fields.has(x.field)).concat(fresh); }   // a later report replaces the FIELDS it has, not the whole group
        else if (!keyOf) cur.rows = cur.rows.filter((x) => groupOf(x.field) !== g).concat(fresh);
        else { const have = new Map(cur.rows.filter((x) => groupOf(x.field) === g).map((x) => [keyOf(x), x]));
          for (const r of fresh) { const k = keyOf(r), old = have.get(k); if (!old || (known(r) || !known(old))) have.set(k, r); }          // the later one, unless it knows less (a person without a role) than the earlier
          cur.rows = cur.rows.filter((x) => groupOf(x.field) !== g).concat([...have.values()]); }
        cur.from[g] = cur.from[g] ? `${cur.from[g]}+${layer.label}` : layer.label;
      }
      out.set(firm, cur);
    }
  }
  return out;
}

const kv = (extra: string): Record<string, string> => Object.fromEntries((extra ?? "").split(";").map((p) => p.trim()).filter(Boolean).map((p) => { const i = p.indexOf("="); return i < 0 ? [p, "yes"] : [p.slice(0, i).trim(), p.slice(i + 1).trim()]; }));
const split = (v: string) => (v ?? "").split(" | ").map((x) => x.trim()).filter(Boolean);

export interface Prov { entity_type: "firm" | "person"; entity_key: string; field: string; value: unknown; source_url: string | null; source_type: string; evidence_quote: string | null; quote_original: string | null; quote_translated: string | null; as_of: string | null; layer: string }
export interface PersonPlan { full_name: string; title: string; role_class: string; seniority: Seniority; background: string | null; prov: Prov }
export interface FirmPlan {
  name: string; website: string; investor_type: string | null; legacy_investor_ids: string[];
  columns: Record<string, unknown>; people: PersonPlan[]; prov: Prov[]; computed: { description: string | null; senior_investors: number | "unknown"; senior_n: number };
  gaps: string[];
}
/** A list record id, or several joined by "|" (an entity that is two list records: Headline Asia + Headline Israel): only well-formed uuids, each once. */
export const splitIds = (s: string): string[] => [...new Set((s ?? "").split("|").map((x) => x.trim().toLowerCase()).filter((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)))];
export interface ListInfo { name: string; website: string; type: string; legacy_ids: string[] }

const SOURCE_TYPES = new Set(["manual", "registry", "company_site", "press_release", "news", "aggregator_snippet", "model_inferred", "legacy"]);
const provOf = (firm: string, r: Row, field: string, value: unknown, extra: Partial<Prov> = {}): Prov => ({
  entity_type: "firm", entity_key: firm, field, value, source_url: r.source_url || null, source_type: SOURCE_TYPES.has(r.source_type) ? r.source_type : "company_site",
  evidence_quote: r.quote || null, quote_original: r.quote_original || r.quote || null, quote_translated: r.quote_translated || null, as_of: kv(r.extra).as_of || null, layer: r.layer ?? "", ...extra,
});

export function planFirm(info: ListInfo, merged: { rows: Row[]; from: Record<string, string> } | undefined): FirmPlan {
  const rows = merged?.rows ?? [], name = info.name, gaps: string[] = [];
  const one = (f: string) => rows.find((r) => r.field === f);
  const prov: Prov[] = [], columns: Record<string, unknown> = {};

  const hq = one("headquarters");
  if (hq) { const e = kv(hq.extra), places = basedInPlaces(hq.quote).filter((x) => !/,/.test(x)), country = normCountry(e.country ?? hq.value.split(", ").slice(1).join(", "));
    const join = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0]);
    columns.hq_city = places.length > 1 && places.some((x) => (e.city ?? hq.value.split(", ")[0]).toLowerCase().includes(x.toLowerCase())) ? join(places) : (e.city ?? hq.value.split(", ")[0]);     // "based in New York City and Silicon Valley": both places
    columns.hq_country = country; prov.push(provOf(name, hq, "firm.headquarters", `${columns.hq_city}, ${country}`)); }
  const offices = rows.filter((r) => r.field === "office");
  // the pages say "based in New York City and Silicon Valley": the offices that the quote itself calls the base ARE the headquarters (owner, 2026-12-02)
  const based = rows.filter((r) => r.field === "office" && kv(r.extra).labeled_hq);
  if (!hq && based.length) { const city = based.map((r) => kv(r.extra).city || r.value.split(", ")[0]), cty = [...new Set(based.map((r) => kv(r.extra).country || r.value.split(", ").slice(1).join(", ")))];
    const join = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0]);
    columns.hq_city = join(city); columns.hq_country = join(cty.map(normCountry)); prov.push(provOf(name, based[0], "firm.headquarters", `${columns.hq_city}, ${columns.hq_country}`)); }
  if (offices.length) { columns.offices = offices.map((r) => { const e = kv(r.extra); if (e.level === "country") return { country: normCountry(e.country ?? r.value), level: "country", ...(e.country_basis ? { country_basis: e.country_basis } : {}) }; return { city: e.city ?? r.value.split(", ")[0], country: normCountry(e.country ?? r.value.split(", ").slice(1).join(", ")), ...(e.address ? { address: e.address } : {}), ...(e.country_basis ? { country_basis: e.country_basis } : {}), ...(e.labeled_hq ? { labeled_hq: true } : {}) }; }); for (const r of offices) prov.push(provOf(name, r, "firm.office", r.value)); }
  const fy = one("founded_year"); if (fy) { columns.founded_year = Number(fy.value); prov.push(provOf(name, fy, "firm.founded_year", Number(fy.value))); }
  for (const [f, col] of [["stages", "stages"], ["sectors", "sectors"], ["geographies", "geographies"]] as const) {
    const rs = rows.filter((r) => r.field === f); if (!rs.length) continue;
    const union = [...new Set(rs.flatMap((r) => split(r.value)))];                       // several rows (each with its own quote) say a part of the stages: all of them
    columns[col] = f === "stages" ? union.sort((a, b) => (STAGE_ORDER as readonly string[]).indexOf(a) - (STAGE_ORDER as readonly string[]).indexOf(b)) : union;
    for (const r of rs) prov.push(provOf(name, r, `firm.${col}`, split(r.value)));
  }
  const oy = one("origin_year"); if (oy) { columns.origin_year = Number(oy.value); prov.push(provOf(name, oy, "firm.origin_year", Number(oy.value))); }
  const sb = one("stage_band"); if (sb) { columns.stage_band = sb.value; prov.push(provOf(name, sb, "firm.stage_band", sb.value)); }
  const bo = one("does_buyout"); if (bo) { columns.does_buyout = /^(true|yes|1)$/i.test(bo.value.trim()); prov.push(provOf(name, bo, "firm.does_buyout", columns.does_buyout)); }
  const cs = one("check_size"); if (cs) { columns.check_size_text = cs.value; prov.push(provOf(name, cs, "firm.check_size", cs.value)); }
  const aum = one("aum"); if (aum) { const e = kv(aum.extra); columns.aum_text = aum.value; if (e.as_of) columns.aum_as_of = e.as_of; else gaps.push("aum without a source date: kept as written, date empty"); prov.push(provOf(name, aum, "firm.aum", aum.value)); }
  const pitch = one("accepts_pitches"); if (pitch) { columns.accepts_pitches = true; columns.pitch_url = pitch.value; prov.push(provOf(name, pitch, "firm.accepts_pitches", pitch.value)); }
  const gc = one("general_contact"); if (gc) prov.push(provOf(name, gc, "firm.general_contact", gc.value));
  for (const f of ["self_description", "self_thesis"]) { const r = one(f); if (r) prov.push(provOf(name, r, `firm.${f}`, r.value)); }
  const it = one("investor_type"); if (it && it.value !== info.type) gaps.push(`the site says ${it.value}, Aviv's list says ${info.type}: Aviv's is kept`);

  // thesis: the platform's points, each with its own source and quote
  const points = rows.filter((r) => r.field === "thesis_point");
  if (points.length) { columns.thesis = points.map((r) => r.value).join("\n"); for (const r of points) prov.push(provOf(name, r, "firm.thesis_point", r.value)); }

  // people
  const people: PersonPlan[] = rows.filter((r) => r.field === "partner").map((r) => {
    const e = kv(r.extra), [pname, ptitle = ""] = r.value.split(" — "), sen = (e.seniority ?? "unknown") as Seniority;
    const person = { full_name: pname.trim(), title: ptitle.trim(), role_class: r.role_class || "other", seniority: sen, background: e.background ?? null };
    return { ...person, prov: provOf(name, r, "person.title", { title: person.title, role_class: person.role_class, seniority: sen }, { entity_type: "person", entity_key: `${name}|${person.full_name}` }) };
  });
  const sc = seniorCount(people);

  // portfolio as listed: one provenance row (a list of names the firm shows, no dates: it is not an investments table)
  const port = rows.filter((r) => r.field === "portfolio");
  if (port.length) prov.push({ entity_type: "firm", entity_key: name, field: "firm.portfolio_listed", value: port.map((r) => ({ name: r.value, ...(kv(r.extra).status ? { status: kv(r.extra).status } : {}) })), source_url: [...new Set(port.map((r) => r.source_url))].join(" | "), source_type: "company_site", evidence_quote: null, quote_original: null, quote_translated: null, as_of: null, layer: port[0].layer ?? "" });

  // computed values: listed as such, with the rows they were built from
  const stages = (columns.stages as string[]) ?? [], sectors = (columns.sectors as string[]) ?? [], geos = (columns.geographies as string[]) ?? [];
  const d = describeFirm({ name, type: info.type, stages, sectors, geographies: geos, headquarters: columns.hq_city ? `${columns.hq_city}, ${columns.hq_country}` : undefined, founded_year: columns.founded_year as number | undefined, stage_band: columns.stage_band as string | undefined });
  if (d) { columns.description = d.text; prov.push({ entity_type: "firm", entity_key: name, field: "firm.description", value: { text: d.text, built_from: d.inputs }, source_url: null, source_type: "model_inferred", evidence_quote: null, quote_original: null, quote_translated: null, as_of: null, layer: "computed" }); }
  else gaps.push("no description: needs the kind of firm and a stage, sector or geography");
  prov.push({ entity_type: "firm", entity_key: name, field: "firm.senior_investors", value: { value: sc.value, n_people: sc.n, senior: sc.senior, unknown: sc.unknown }, source_url: null, source_type: "model_inferred", evidence_quote: null, quote_original: null, quote_translated: null, as_of: null, layer: "computed" });
  if (!people.length) gaps.push("no people found");
  return { name, website: info.website, investor_type: info.type || null, legacy_investor_ids: info.legacy_ids, columns, people, prov, computed: { description: d?.text ?? null, senior_investors: sc.value, senior_n: sc.n }, gaps };
}

/** Everything to write, and a count of it. */
export function planAll(list: ListInfo[], layers: Layer[]): { plans: FirmPlan[]; totals: Record<string, number> } {
  const merged = mergeLayers(layers), plans = list.map((l) => planFirm(l, merged.get(l.name)));
  const totals = { firms: plans.length, firms_with_data: plans.filter((p) => Object.keys(p.columns).length > 0).length, people: plans.reduce((a, p) => a + p.people.length, 0), provenance_rows: plans.reduce((a, p) => a + p.prov.length + p.people.length, 0), descriptions: plans.filter((p) => p.computed.description).length };
  return { plans, totals };
}

/** The old list records a firm IS, found by its website's registrable domain (the old id keeps the watchlist, the SEC filings and the tier working for it). Only for a firm that is written anyway: no empty firm is created for an old record. */
export function legacyIdsByDomain(plans: FirmPlan[], legacy: Array<{ id: string; website: string | null }>): FirmPlan[] {
  const dom = (w: string | null | undefined): string => { const t = (w ?? "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, ""); const p = t.split("."); return p.length >= 3 && /^(co|com|org|net|ac)$/.test(p[p.length - 2]) ? p.slice(-3).join(".") : p.slice(-2).join("."); };
  const by = new Map<string, string[]>(); for (const l of legacy) { const d = dom(l.website); if (d) by.set(d, [...(by.get(d) ?? []), l.id]); }
  return plans.map((p) => { const ids = by.get(dom(p.website)) ?? []; return ids.length ? { ...p, legacy_investor_ids: [...new Set([...p.legacy_investor_ids, ...ids])] } : p; });
}
