/**
 * lib/funds/describe.ts — the platform's own description of a fund (owner, 2026-12-01). Pure.
 * A description is NOT the firm's words (a tagline, a statistic, a mood): it is built from verified facts, in one fixed structure for every firm:
 *   "<Name> is a <kind of firm> [headquartered in <place, only when a page says so>] [investing at the <stages> stage(s)] [in <sectors>] [across <geographies>]. [Founded in <year>.]"
 * A fact the firm's pages do not state is left out, never filled; without the kind of firm and at least one of headquarters (stated) / stage / sector / geography there is no description (an empty field is better than a vague one).
 * It is a computed value (P8): it carries the list of fields it was built from, each with the id of the row that holds its source and quote (field@id), and no quote of its own.
 */
export const TYPE_LABEL: Record<string, string> = {
  vc: "venture capital firm", cvc: "corporate venture capital arm", micro_vc: "micro venture capital fund", accelerator: "accelerator",
  pe: "private equity firm", growth: "growth investment firm", family_office: "family office", other: "investment firm",
};
export interface DescribeFacts { refs?: Record<string, string>; stage_band?: string; name: string; type?: string; stages?: string[]; sectors?: string[]; geographies?: string[]; headquarters?: string; founded_year?: number | string | null }
export interface Described { text: string; inputs: string[] }

const MAX_ITEMS = 6;
const clean = (xs?: string[]) => [...new Set((xs ?? []).map((x) => x.trim()).filter(Boolean))];
/** Not a sector: a fragment that ends in a modifier ("technology-enabled"), or a word that says nothing ("technology", "companies"). */
const VAGUE_SECTOR = /(-enabled|-based|-driven|-focused|-first|-native)$|^(technology|tech|innovation|companies|startups|start-ups|businesses|founders|other|various|and more)$/i;
const WORLDWIDE = /^(global|globally|worldwide|international)$/i;
const list = (xs: string[]): string => { const a = xs.slice(0, MAX_ITEMS), more = xs.length > MAX_ITEMS; const s = a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a[0]; return more ? `${a.join(", ")} and more` : s; };
const article = (w: string) => (/^[aeiou]/i.test(w) ? "an" : "a");

export function describeFirm(f: DescribeFacts): Described | null {
  const type = (f.type ?? "").trim().toLowerCase(), label = TYPE_LABEL[type];
  const stages = clean(f.stages), sectors = clean(f.sectors).filter((x) => !VAGUE_SECTOR.test(x)), allGeos = clean(f.geographies), geos = allGeos.filter((x) => !WORLDWIDE.test(x)), worldwide = allGeos.length > geos.length;
  if (!f.name?.trim() || !label || !(stages.length || sectors.length || geos.length || worldwide || f.headquarters?.trim() || f.stage_band === "early")) return null;
  const inputs = ["type"]; let t = `${f.name.trim()} is ${article(label)} ${label}`;
  if (f.headquarters?.trim()) { t += ` headquartered in ${f.headquarters.trim()}`; inputs.push("headquarters"); }
  if (stages.length) { t += ` investing at the ${list(stages)} ${stages.length > 1 ? "stages" : "stage"}`; inputs.push("stages"); } else if (f.stage_band === "early") { t += " investing at the early stage"; inputs.push("stage_band"); } else if (sectors.length || geos.length || worldwide) t += " investing";
  if (sectors.length) { t += ` in ${list(sectors)}`; inputs.push("sectors"); }
  if (geos.length) { t += ` across ${list(geos)}`; inputs.push("geographies"); } else if (worldwide) { t += " globally"; inputs.push("geographies"); }
  t += ".";
  const y = Number(f.founded_year); if (Number.isInteger(y) && y > 1800) { t += ` Founded in ${y}.`; inputs.push("founded_year"); }
  return { text: t, inputs: inputs.map((i) => (f.refs?.[i] ? `${i}@${f.refs[i]}` : i)) };
}
