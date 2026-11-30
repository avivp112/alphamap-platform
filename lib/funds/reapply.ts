/**
 * lib/funds/reapply.ts — the CURRENT rules applied to a dry-run report that already exists (no model, no network, no cost). Pure.
 * A rule that depends only on a value and its quote is applied here; what needs the page again (more offices than the model listed) is a separate, small run (FIELDS=offices).
 *   - description: must say what the firm is or who it backs, and not be a statistic (describesFirm);
 *   - contact_page: a bare link to a contact page is not stored;
 *   - headquarters: only when the quote SAYS so (headquartered / based in / head office); an address alone becomes an office;
 *   - people: seniority recomputed from the title as written; the per-firm count of senior investors (a number, or "unknown" above 30% unknown).
 */
import { HQ_EXPLICIT, describesFirm } from "./firmExtract.ts";
import { seniorityOf, seniorCount, type Seniority } from "./partners.ts";

export type Row = Record<string, string>;
export interface Change { id: string; firm: string; field: string; change: string; value: string }

export function reapplyRules(rows: Row[]): { rows: Row[]; changes: Change[] } {
  const changes: Change[] = [], out: Row[] = [];
  const note = (r: Row, change: string) => changes.push({ id: r.id, firm: r.firm, field: r.field, change, value: r.value.slice(0, 80) });
  for (const r0 of rows) {
    if (r0.field === "senior_investors") continue;                                              // recomputed below
    const r = { ...r0 };
    if (r.status === "accepted") {
      if (r.field === "description" && !describesFirm(r.quote)) { r.status = "rejected"; r.reason = "does_not_say_what_the_firm_is"; note(r, "description → rejected"); }
      else if (r.field === "contact_page") { r.status = "rejected"; r.reason = "only_a_link_to_a_contact_page"; note(r, "contact_page → rejected"); }
      else if (r.field === "headquarters" && !HQ_EXPLICIT.test(r.quote)) { r.field = "office"; r.extra = "moved_from_headquarters: no explicit statement"; note(r, "headquarters → office"); }
      else if (r.field === "partner") {
        const title = (r.value.split(" — ")[1] ?? "").trim(), was = (/seniority=([a-z_]+)/.exec(r.extra) ?? [])[1], now: Seniority = was === "unknown" || !title ? "unknown" : seniorityOf(title);
        if (was === undefined) r.extra = `${r.extra ? r.extra + "; " : ""}seniority=${now}`;                // a report from before the field existed
        if (was !== now) { if (was !== undefined) r.extra = r.extra.replace(/seniority=[a-z_]+/, `seniority=${now}`); note(r, `seniority ${was ?? "none"} → ${now}`); }
      }
    }
    out.push(r);
  }
  const firms = [...new Set(rows.map((r) => r.firm))];
  firms.forEach((firm) => {
    const people = out.filter((r) => r.firm === firm && r.field === "partner" && r.status === "accepted").map((r) => ({ seniority: ((/seniority=([a-z_]+)/.exec(r.extra) ?? [])[1] ?? "unknown") as Seniority }));
    const c = seniorCount(people), first = out.find((r) => r.firm === firm);
    out.push({ ...Object.fromEntries(Object.keys(first ?? {}).map((k) => [k, ""])), id: `${(first?.id ?? "f").split(".").slice(0, 2).join(".")}.sr`, firm, field: "senior_investors", status: "computed", value: String(c.value), extra: `n_people=${c.n}; senior=${c.senior}; unknown=${c.unknown}; shown as "unknown" when more than 30% of the people have no known role or none were found` });
  });
  return { rows: out, changes };
}
