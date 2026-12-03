/**
 * lib/funds/reapply.ts — the CURRENT rules applied to a dry-run report that already exists (no model, no network, no cost). Pure.
 * A rule that depends only on a value and its quote is applied here; what needs the page again (more offices than the model listed) is a separate, small run (FIELDS=offices).
 *   - description / thesis from the site: kept as the firm's own words (self_description / self_thesis: evidence, never shown); the description is the platform's own sentence, built from verified fields (describeFirm);
 *   - contact_page: a bare link to a contact page is not stored;
 *   - headquarters: only when the quote SAYS so (headquartered / based in / head office); an address alone becomes an office;
 *   - people: seniority recomputed from the title as written; the per-firm count of senior investors (a number, or "unknown" above 30% unknown).
 */
import { HQ_EXPLICIT, FIRM_FACTS, POLICY_FIELDS, notAPolicyPage, opensAboutFirm, speaksForFirm, statesAum, isTestimonial, aboutWhereFirmInvests, isTagOrNavList, PREDECESSOR } from "./firmExtract.ts";
import { stagesFromQuote, stageBandFromQuote } from "./stages.ts";
import { checkSizeFromQuote, geographiesFromQuote } from "./quoteFacts.ts";
import { describeFirm } from "./describe.ts";
import { kindOfPath } from "./firmPages.ts";
import { seniorityOf, seniorCount, type Seniority } from "./partners.ts";

export type Row = Record<string, string>;
export interface Change { id: string; firm: string; field: string; change: string; value: string }

export function reapplyRules(rows: Row[], types: Map<string, string> = new Map()): { rows: Row[]; changes: Change[] } {
  const changes: Change[] = [], out: Row[] = [];
  const note = (r: Row, change: string) => changes.push({ id: r.id, firm: r.firm, field: r.field, change, value: r.value.slice(0, 80) });
  for (const r0 of rows) {
    if (r0.field === "senior_investors" || (r0.field === "description" && r0.status === "computed")) continue;                                              // recomputed below
    const r = { ...r0 };
    if (r.status === "accepted") {
      if (r.field === "description" || r.field === "thesis") { r.extra = "internal: the site's own words, never shown"; r.field = `self_${r.field}`; note(r, `${r0.field} → ${r.field} (internal)`); }
      else if (r.field === "thesis_point" && r.quote && !speaksForFirm(r.quote, r.firm)) { r.status = "rejected"; r.reason = "quote_is_not_about_the_firm"; note(r, "thesis_point → rejected (the quote is not about the firm)"); }
      else if (r.field === "thesis_point" && /^(portfolio|news)$/.test(kindOfPath(r.source_url)) && !(/^(we|our|us)\b/i.test(r.quote) || (r.quote.split(/\s+/).slice(0, 3).join(" ").toLowerCase().includes(r.firm.split(/\s+/)[0].toLowerCase())))) { r.status = "rejected"; r.reason = "about_another_company_on_a_portfolio_or_news_page"; note(r, "thesis_point → rejected (about another company)"); }
      else if (r.field === "office" && /^(.+), \1$/i.test(r.value)) { const c = r.value.split(", ")[0]; r.value = c; r.extra = `${r.extra.replace(/city=[^;]*;?\s*/, "").replace(/country=[^;]*/, "").trim()}; city=; country=${c}; level=country`.replace(/^;\s*/, ""); note(r, "office: city = country → country-level office"); }
      else if (r.field === "sectors" && isTagOrNavList(r.quote)) { r.status = "rejected"; r.reason = "tags_or_navigation_are_not_sectors"; note(r, "sectors → rejected (tags or numbered navigation)"); }
      else if (r.field === "aum" && !statesAum(r.quote)) { r.status = "rejected"; r.reason = "quote_does_not_say_assets_under_management"; note(r, "aum → rejected (a fund size, returns or a bare number is not AUM)"); }
      else if (POLICY_FIELDS.has(r.field) && isTestimonial(r.quote)) { r.status = "rejected"; r.reason = "testimonial_not_the_firms_policy"; note(r, `${r0.field} → rejected (a testimonial)`); }
      else if (r.field === "geographies" && r.quote && !aboutWhereFirmInvests(r.quote)) { r.status = "rejected"; r.reason = "quote_is_not_about_where_the_firm_invests"; note(r, "geographies → rejected (teams or offices, not where it invests)"); }
      else if (POLICY_FIELDS.has(r.field) && r.source_url && notAPolicyPage(r.source_url)) { r.status = "rejected"; r.reason = "policy_is_not_taken_from_a_news_or_portfolio_page"; note(r, `${r0.field} → rejected (a deal or a company page is not the firm's policy)`); }
      else if (FIRM_FACTS.has(r.field) && /^(portfolio|news)$/.test(kindOfPath(r.source_url)) && !opensAboutFirm(r.quote, r.firm, true)) { r.status = "rejected"; r.reason = "about_a_company_on_a_portfolio_or_news_page"; note(r, `${r0.field} → rejected (about a company on a portfolio or news page)`); }
      else if (r.field === "founded_year" && PREDECESSOR.test(r.quote)) { r.field = "origin_year"; note(r, "founded_year → origin_year (the quote speaks of a predecessor)"); }
      else if ((r.field === "geographies") && /(^|\s\|\s)(other|others|and other|more)\b/i.test(r.value)) { r.value = r.value.split(" | ").filter((x) => !/^(other|others|and other|more)\b/i.test(x)).join(" | "); note(r, "geographies: 'other …' is not a place"); }
      else if (r.field === "stages" && r.quote) { const st = stagesFromQuote(r.quote).join(" | "); if (!st) { r.status = "rejected"; r.reason = "stage_not_in_quote"; note(r, "stages → rejected (the quote states no stage of the firm)"); } else if (st !== r.value) { r.value = st; note(r, "stages: the range in the quote is every stage in it"); } }
      else if (r.field === "contact_page") { r.status = "rejected"; r.reason = "only_a_link_to_a_contact_page"; note(r, "contact_page → rejected"); }
      else if (r.field === "headquarters" && !HQ_EXPLICIT.test(r.quote)) { r.field = "office"; r.extra = "moved_from_headquarters: no explicit statement"; note(r, "headquarters → office"); }
      else if (r.field === "partner") {
        const title = (r.value.split(" — ")[1] ?? "").trim(), was = (/seniority=([a-z_]+)/.exec(r.extra) ?? [])[1], now: Seniority = was === "unknown" || !title ? "unknown" : seniorityOf(title, r.firm);
        if (was === undefined) r.extra = `${r.extra ? r.extra + "; " : ""}seniority=${now}`;                // a report from before the field existed
        if (was !== now) { if (was !== undefined) r.extra = r.extra.replace(/seniority=[a-z_]+/, `seniority=${now}`); note(r, `seniority ${was ?? "none"} → ${now}`); }
      }
    }
    out.push(r);
  }
  // what a thesis quote says in passing is read for the firm too, on a report made before the rule existed (a check size, the places the founders come from, the stages)
  for (const firm of [...new Set(out.map((r) => r.firm))]) {
    const mine = out.filter((r) => r.firm === firm && r.status === "accepted"), th = mine.filter((r) => r.field === "thesis_point" && r.source_url && !notAPolicyPage(r.source_url));
    const add = (field: string, value: string, from: Row, n: number) => { out.push({ ...from, id: `${from.id}.x${n}`, field, value, extra: "from a thesis quote" }); note(out[out.length - 1], `${field}: read from a thesis quote`); };
    if (!mine.some((r) => r.field === "check_size")) for (const t of th) { const cs = checkSizeFromQuote(t.quote); if (cs) { add("check_size", cs, t, 1); break; } }
    const haveG = new Set(mine.filter((r) => r.field === "geographies").flatMap((r) => r.value.split(" | "))), haveS = new Set(mine.filter((r) => r.field === "stages").flatMap((r) => r.value.split(" | ")));
    let k = 2; for (const t of th) {
      const g = geographiesFromQuote(t.quote).filter((x) => !haveG.has(x)); if (g.length) { add("geographies", g.join(" | "), t, k++); g.forEach((x) => haveG.add(x)); }
      const st = stagesFromQuote(t.quote).filter((x) => !haveS.has(x)); if (st.length) { add("stages", st.join(" | "), t, k++); st.forEach((x) => haveS.add(x)); }
      if (stageBandFromQuote(t.quote) && !mine.some((r) => r.field === "stage_band") && !out.some((r) => r.firm === firm && r.field === "stage_band" && r.status === "accepted")) add("stage_band", "early", t, k++);
    }
  }
  const firms = [...new Set(rows.map((r) => r.firm))];
  firms_loop: for (const firm of [...new Set(rows.map((r) => r.firm))]) {
    const acc = (f: string) => out.find((r) => r.firm === firm && r.field === f && r.status === "accepted")?.value ?? "", split = (v: string) => v.split(" | ").map((x) => x.trim()).filter(Boolean);
    const refs: Record<string, string> = {}; for (const f of ["stages", "sectors", "geographies", "headquarters", "founded_year"]) { const r = out.find((x) => x.firm === firm && x.field === f && x.status === "accepted"); if (r) refs[f] = r.id; } refs.type = types.get(firm.toLowerCase()) ? "aviv_list" : out.find((x) => x.firm === firm && x.field === "investor_type" && x.status === "accepted")?.id ?? "";
    const d = describeFirm({ refs, name: firm, type: types.get(firm.toLowerCase()) || acc("investor_type"), stages: [...new Set(out.filter((x) => x.firm === firm && x.field === "stages" && x.status === "accepted").flatMap((x) => split(x.value)))], sectors: split(acc("sectors")), geographies: split(acc("geographies")), headquarters: acc("headquarters"), founded_year: acc("founded_year"), stage_band: acc("stage_band") });
    if (!d) continue firms_loop;
    const first = out.find((r) => r.firm === firm);
    out.push({ ...Object.fromEntries(Object.keys(first ?? {}).map((k) => [k, ""])), id: `${(first?.id ?? "f").split(".").slice(0, 2).join(".")}.ds`, firm, field: "description", status: "computed", value: d.text, extra: `built from: ${d.inputs.join(", ")}; the platform's own sentence, one structure for every firm` });
  }
  firms.forEach((firm) => {
    const people = out.filter((r) => r.firm === firm && r.field === "partner" && r.status === "accepted").map((r) => ({ seniority: ((/seniority=([a-z_]+)/.exec(r.extra) ?? [])[1] ?? "unknown") as Seniority }));
    const c = seniorCount(people), first = out.find((r) => r.firm === firm);
    out.push({ ...Object.fromEntries(Object.keys(first ?? {}).map((k) => [k, ""])), id: `${(first?.id ?? "f").split(".").slice(0, 2).join(".")}.sr`, firm, field: "senior_investors", status: "computed", value: String(c.value), extra: `n_people=${c.n}; senior=${c.senior}; unknown=${c.unknown}; shown as "unknown" when more than 30% of the people have no known role or none were found` });
  });
  return { rows: out, changes };
}
