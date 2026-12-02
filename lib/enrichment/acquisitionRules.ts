/**
 * lib/enrichment/acquisitionRules.ts — two rules for a purchase before it becomes a status (owner, 2026-12-02: Fabrix, Codecov, BridgeFT). Pure.
 *
 * 1. IDENTITY, by domain and not by name: "Fabrix Systems" (bought by Ericsson in 2014) and Fabrix.ai (CloudFabrix until 2025) are two companies with one name. The company is the one at the domain on file.
 *      ok          — the page that tells of the purchase names the company's domain, or its own words (around the company's name) share enough with the company's own site;
 *      mismatch    — the page names the same brand at another domain ("fabrix.com" for fabrix.ai), or the purchase is dated before the founding year on file: another entity's purchase;
 *      unverified  — neither: not a verdict, shown in the report.
 * 2. DIRECTION, who bought whom, only from a press release of one of the parties: the company's own site, the buyer's own site, or a press wire (PR Newswire, Business Wire, GlobeNewswire, Accesswire). A
 *    headline of an outlet can have the two the wrong way round (Phenom: the buyer was taken for the bought).
 * A purchase is accepted when its identity is "ok" and its direction is settled (owner, 2026-12-02, second version): a press release of one of the parties, or at least two independent outlets that agree on the buyer
 * (different registrable domains, none of them the company's or the buyer's own, none a site that gathers other sites' news — signalbase, privsource… — nor a data platform). "Unverified" is not accepted: it stays a candidate.
 * ACQUISITION_RULES=v1 is the first version (identity: only a mismatch stops; direction: a party's release alone), ACQUISITION_RULES=off no rules (writeCompany.ts), to compare the three on the 43 purchases of batch 9.
 */
import { brandLabelMatches } from "./ownDomain.ts";
import { identityOverlap } from "./identityMismatch.ts";
import { isDataPlatformUrl } from "./dataPlatforms.ts";
import { registrable } from "./addCompanies.ts";

export interface AcquisitionJudgement {
  identity: { verdict: "ok" | "unverified" | "mismatch"; how: string };
  direction: { verdict: "party_release" | "independent_outlets" | "not_party_release"; how: string };
  accepted: boolean;
}

/** Sites that gather other sites' news: never a source for who bought whom, and not counted as an independent outlet. */
const AGGREGATORS = /(^|\.)(signalbase|privsource|newsbreak|flipboard|feedly|alltop|newsnow|inoreader|newslookup|newsbtc|tipranks|stocktwits|investing|marketscreener|finanznachrichten|globalcapital|vcnewsdaily|startupticker|tracxn|craft|owler|growjo|zoominfo|rocketreach|cbinsights|dealroom|pitchbook|crunchbase)\.[a-z.]+$/i;
export const isAggregatorUrl = (url: string): boolean => AGGREGATORS.test(hostOf(url)) || isDataPlatformUrl(url);
const WIRES = /(^|\.)(prnewswire|businesswire|globenewswire|accessnewswire|accesswire)\.[a-z.]+$/i;
export const hostOf = (url: string | null | undefined): string => { try { return new URL((url ?? "").startsWith("http") ? url! : `https://${url}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "fabrix.ai" from "https://www.fabrix.ai/about": the last two labels (three for co.uk-like endings). */
export function domainOf(website: string | null | undefined): string {
  const h = hostOf(website); if (!h) return "";
  const p = h.split("."); return p.length > 2 && /^(co|com|org|net|ac|gov)$/.test(p[p.length - 2]) ? p.slice(-3).join(".") : p.slice(-2).join(".");
}

export function judgeAcquisition(o: {
  companyName: string; companyWebsite: string | null; foundedYear: number | null;
  acquirer: string; date: string | null; url: string; sourceType?: string | null;
  /** The addresses of other news items that name the same buyer for the same company (the caller reads them from the company's news). */
  agreeing?: string[];
  /** "v1": the first version of the two rules; the default is the second. */
  version?: "v1" | "v2";
  /** The page that tells of the purchase: its title and text (the quote when the page was not kept). */
  text: string;
  /** The company's own pages. */
  ownSiteText: string;
}): AcquisitionJudgement {
  const dom = domainOf(o.companyWebsite), label = dom.split(".")[0];
  const text = o.text ?? "", low = text.toLowerCase();
  // identity
  let identity: AcquisitionJudgement["identity"] = { verdict: "unverified", how: dom ? `the page does not name ${dom}` : "no domain on file" };
  const year = o.date ? Number(o.date.slice(0, 4)) : null;
  if (dom && low.includes(dom)) identity = { verdict: "ok", how: `the page names ${dom}` };
  else {
    const other = dom && label.length >= 4 ? [...low.matchAll(new RegExp(`(?<![\\p{L}\\p{N}.-])${esc(label)}\\.(?:[a-z]{2,3}(?:\\.[a-z]{2})?)(?![\\p{L}\\p{N}])`, "gu"))].map((m) => m[0]).find((d) => d !== dom) : undefined;
    if (other) identity = { verdict: "mismatch", how: `the page names the same brand at another domain: ${other} (on file: ${dom})` };
    else if (year && o.foundedYear && year < o.foundedYear) identity = { verdict: "mismatch", how: `the purchase is dated ${year}, before the founding year on file (${o.foundedYear}): another entity` };
    else if (o.ownSiteText.length > 200) {
      const at = low.indexOf(o.companyName.toLowerCase());
      const window = at >= 0 ? text.slice(Math.max(0, at - 350), at + 350) : text.slice(0, 700);
      const ov = identityOverlap(window, o.ownSiteText, 0.25);
      if (ov && ov.share >= 0.25) identity = { verdict: "ok", how: `its words share ${Math.round(ov.share * 100)}% with the company's own site` };
      else identity = { verdict: "unverified", how: `${dom ? `the page does not name ${dom}; ` : ""}${ov ? `its words share ${Math.round(ov.share * 100)}% with the company's own site` : "too little text to compare with the company's own site"}` };
    }
  }
  // direction
  const host = hostOf(o.url);
  let direction: AcquisitionJudgement["direction"] = { verdict: "not_party_release", how: `${host || "the page"} is an outlet, not a party's own release` };
  if (o.sourceType === "company_site" || (dom && (host === dom || host.endsWith(`.${dom}`)))) direction = { verdict: "party_release", how: "the company's own site" };
  else if (o.acquirer && (brandLabelMatches(o.url, o.acquirer) || brandLabelMatches(o.url, o.acquirer.replace(/\s+(holdings?|group|inc|ltd|llc|corp)\.?$/i, "")))) direction = { verdict: "party_release", how: `the buyer's own site (${host})` };
  else if (WIRES.test(host)) direction = { verdict: "party_release", how: `a press wire (${host})` };
  // The second version: independent outlets that agree (the first accepted a party's release alone).
  if (direction.verdict === "not_party_release" && o.version !== "v1") {
    const own = new Set([dom, registrable(host)].filter(Boolean));
    const buyerHosts = (u: string) => brandLabelMatches(u, o.acquirer) || brandLabelMatches(u, o.acquirer.replace(/\s+(holdings?|group|inc|ltd|llc|corp)\.?$/i, ""));
    const outlets = new Set<string>();
    for (const u of [o.url, ...(o.agreeing ?? [])]) {
      if (!u || isAggregatorUrl(u) || buyerHosts(u)) continue;
      const r = registrable(hostOf(u)); if (!r || (dom && r === dom)) continue;
      outlets.add(r);
    }
    void own;
    if (outlets.size >= 2) direction = { verdict: "independent_outlets", how: `${outlets.size} independent outlets agree on the buyer: ${[...outlets].slice(0, 4).join(", ")}` };
    else direction = { verdict: "not_party_release", how: `${host || "the page"} is ${isAggregatorUrl(o.url) ? "a site that gathers other sites' news, never a source for the direction" : "an outlet"}; ${outlets.size} independent outlet(s) name this buyer — two are needed, or a party's own release` };
  }
  const directionOk = direction.verdict === "party_release" || direction.verdict === "independent_outlets";
  const identityOk = o.version === "v1" ? identity.verdict !== "mismatch" : identity.verdict === "ok";
  return { identity, direction, accepted: identityOk && directionOk };
}
