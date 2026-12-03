/**
 * lib/funds/ownerFacts.ts — facts the OWNER supplies from a source the pipeline cannot read (a fund-closing press release, a regulator's page): docs/vc_funds/owner_facts.csv. Pure.
 * P1 still holds: a row needs the address of the page AND the sentence on it; a row without either is refused, never stored. These rows are loaded LAST and are not re-judged by the rules
 * (they are the owner's decision), so for a field they replace what the pipeline extracted (stages: the owner's list is THE stages).
 *   columns: firm, field, value, source_url, source_type (press_release | company_site | registry | news; default press_release), quote, note
 *   value: a list is "Seed | Series A"; partner: "Jane Smith — General Partner"; does_buyout: true
 */
import { seniorityOf, partnerClass } from "./partners.ts";
import type { Row } from "./writePlan.ts";

export const OWNER_FIELDS = new Set(["stages", "sectors", "geographies", "check_size", "aum", "founded_year", "origin_year", "stage_band", "does_buyout", "headquarters", "partner", "investor_type"]);
const TYPES = new Set(["press_release", "company_site", "registry", "news"]);

export function parseOwnerFacts(rows: Array<Record<string, string>>): { rows: Row[]; refused: Array<{ line: number; firm: string; field: string; why: string }> } {
  const out: Row[] = [], refused: Array<{ line: number; firm: string; field: string; why: string }> = [];
  rows.forEach((r, i) => {
    const firm = (r.firm ?? "").trim(), field = (r.field ?? "").trim(), value = (r.value ?? "").trim(), url = (r.source_url ?? "").trim(), quote = (r.quote ?? "").trim(), type = (r.source_type ?? "").trim() || "press_release";
    if (!firm && !field && !value) return;                                                       // an empty line
    const no = (why: string) => refused.push({ line: i + 2, firm, field, why });
    if (!firm || !field || !value) return no("firm, field and value are required");
    if (!OWNER_FIELDS.has(field)) return no(`field "${field}" is not one of: ${[...OWNER_FIELDS].join(", ")}`);
    if (!/^https?:\/\/\S+$/.test(url)) return no("source_url is required (the page the sentence is on)");
    if (quote.length < 8) return no("quote is required (the sentence on that page, word for word)");
    if (!TYPES.has(type)) return no(`source_type "${type}" is not one of: ${[...TYPES].join(", ")}`);
    let extra = "", role = "";
    if (field === "partner") { const [name, title = ""] = value.split(" — "); extra = `seniority=${title.trim() ? seniorityOf(title.trim(), firm) : "unknown"}`; role = title.trim() ? partnerClass(title.trim(), firm) : "unknown"; out.push({ id: `owner.${i + 2}`, firm, field, status: "accepted", value: `${name.trim()} — ${title.trim()}`, reason: "", source_url: url, source_type: type, quote, quote_original: quote, quote_translated: "", role_class: role, extra }); return; }
    out.push({ id: `owner.${i + 2}`, firm, field, status: "accepted", value, reason: "", source_url: url, source_type: type, quote, quote_original: quote, quote_translated: "", role_class: "", extra });
  });
  return { rows: out, refused };
}
