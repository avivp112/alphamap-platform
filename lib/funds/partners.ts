/**
 * lib/funds/partners.ts — who is a senior investor (rule 4, owner 2026-11-26, widened 2026-11-30). Pure.
 * The title is kept exactly as written; `seniority` is the normalized field the metrics and the UI use ("Senior investors", not "Partners"):
 *   senior_investor: any Partner on the investing side (General / Managing / Founding / Investment / plain), a Managing Director on the investing side, and the firm's founder with an investing role ("Founder and Investor").
 *   other: Operating / Venture / Advisory Partner, Scout, EIR, Limited Partner, "Partner, <non-investing field>" and "Managing Director, <non-investing field>" (Finance, Platform …), Director alone, Principal, VP, Associate, Analyst, staff.
 *   unknown: the page gives no role (a group label such as "Early", or no title next to the name).
 * Names must be full names.
 */
export type Seniority = "senior_investor" | "other" | "unknown";
const NON_INVESTING = "portfolio success|propulsion|value creation|portfolio operations|portfolio support|capital formation|investor relations|investor services|research|platform|talent|recruiting|recruitment|marketing|communications|brand|events|operations|business operations|fund operations|fund administration|finance|accounting|tax|treasury|legal|community|compliance|administration|human resources|hr|people|office|technology|engineering";
const NON_INVESTING_PARTNER = new RegExp("\\bpartner\\b[,\\s&/-]+(?:and\\s+)?(?:head of\\s+|chief\\s+)?(?:" + NON_INVESTING + ")\\b");
const NON_INVESTING_PREFIX = new RegExp("\\b(?:" + NON_INVESTING + "|business development|bd|sales|client|channel)\\s+partner\\b");
export type RoleClass = "partner" | "venture_partner" | "operating_partner" | "eir" | "advisor" | "other" | "unknown";

/** A group label of a team page (a filter or a heading), not a role: "Early", "Investment Team", "All". Its person's role is unknown. */
export const isGroupLabel = (title: string): boolean => /^(all|early|growth|late|seed|investment|investments|investment team|investment all|investing|team|leadership|people|everyone|stage)$/i.test((title ?? "").replace(/[^a-z\s]/gi, " ").replace(/\s+/g, " ").trim());

/** The title names ANOTHER organisation ("Managing Director, Granaria Holdings", "EVP and CIO, Schneider"): the person is an advisor / investor / friend of the firm, not a member of its team. The firm's own name after the comma is its own. */
export function namesAnotherOrganization(title: string, firmName = ""): boolean {
  const m = /,\s*((?:[A-Z][\w&.'-]*\s*){1,4})$/.exec((title ?? "").trim()); if (!m) return false;
  const org = m[1].trim(), first = (firmName.split(/\s+/)[0] ?? "").toLowerCase();
  if (first && org.toLowerCase().includes(first)) return false;
  return /\b(Holdings|Ventures|Group|Inc\.?|Corp\.?|LLC|Ltd|Labs|Technologies|Systems|Bank|Industries|Intuit|Schneider|Google|Microsoft|Amazon|Meta|Apple)\b/.test(org);   // only what is clearly a company: "Capital", "Fund", "Partners" also name fields (Capital Markets, Fund Operations)
}

export function partnerClass(title: string, firmName = ""): RoleClass {
  if (namesAnotherOrganization(title, firmName)) return "advisor";
  const t = (title ?? "").toLowerCase().replace(/[^a-z0-9&/\-\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return "other";
  if (/\b(emerit[ua]s?|retired|honorary|former|late)\b/.test(t)) return "other";                  // "Partner Emeritus" is not a working partner
  if (/\bpartner(s|ship|ships)? (relations?|success|acceleration|development|management|programs?|engagement|marketing|manager|operations)\b/.test(t) || /\bpartnerships?\b/.test(t)) return "other";   // not the investment side
  // "Partner, <field>" where the field is not investing: capital formation, investor relations, research, platform, talent, marketing, operations, finance, legal, community
  if (NON_INVESTING_PARTNER.test(t)) return "other";
  if (NON_INVESTING_PREFIX.test(t)) return "other";                                            // "Business Development Partner", "Research Partner", "Talent Partner"
  if (/\b(advisory|board) partner\b/.test(t)) return "advisor";                       // not a member of the investing team
  if (/\bai partner\b/.test(t)) return "venture_partner";                                    // practitioners who invest alongside the fund, like a Venture Partner (AIX; owner to confirm)
  if (/\bventure partner\b/.test(t)) return "venture_partner";
  if (/\boperating partner\b/.test(t)) return "operating_partner";
  if (/\bentrepreneur[- ]in[- ]residence\b|\beir\b/.test(t)) return "eir";
  if (/\badvis[oe]r\b|\bscout\b|\bmentor\b|\bboard member\b/.test(t)) return "advisor";
  if (/\b(general|managing|founding) partner\b/.test(t)) return "partner";
  if (/(?<!\b(?:talent|platform|limited|executive|channel|technical|associate|strategic|community|marketing|portfolio|knowledge|network|investor|client|sales) )\bpartner\b/.test(t)
      && !/\bpartnerships?\b/.test(t.replace(/\bpartner\b/g, ""))) return "partner";
  return "other";
}

/** A full name: at least two words of two letters or more ("Jane Smith", "Jane Q. Smith"); not a lone first name, not initials. */
export function isFullName(name: string): boolean {
  const toks = (name ?? "").replace(/^(dr|prof|mr|mrs|ms)\.?\s+/i, "").trim().split(/\s+/).filter(Boolean);
  const initials = (w: string) => /^(\p{L}\.){2,3}$/u.test(w), word = (w: string) => !initials(w) && /\p{L}{2,}/u.test(w.replace(/\./g, ""));   // "A.J." is a first name, "J." alone is not
  return toks.length >= 2 && toks.some(word) && toks.every((w) => word(w) || initials(w) || (/^\p{L}\.?$/u.test(w) && toks.length > 2)) && !/[@\d]/.test(name);
}

/** The normalized seniority of a title as written. An empty title is unknown. */
export function seniorityOf(title: string, firmName = ""): Seniority {
  if (namesAnotherOrganization(title, firmName)) return "other";
  const t = (title ?? "").toLowerCase().replace(/[^a-z0-9&/\-\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return "unknown";
  const cls = partnerClass(t, firmName);
  // "Partner & COO": a Partner whose own job is not investing (a chief of operations, finance, technology, people, legal) — unless it is a General / Managing / Founding Partner, which is the fund's own seat
  const nonInvestingChief = (/\b(coo|cfo|cto|cmo|chro|cpo|general counsel|head of (?:ir|investor relations|finance|operations|platform|talent|people|legal|marketing|product|compliance|hr)|chief (?!investment\b|investing\b)[a-z ]+ officer)\b/.test(t)) && !/\binvest/.test(t) && !/\b(general|managing|founding) partner\b/.test(t);
  if (cls === "partner") return nonInvestingChief ? "other" : "senior_investor";
  if (cls !== "other") return "other";                                                   // venture / operating / advisory partner, EIR, advisor, scout
  if (/\b(emerit[ua]s?|retired|honorary|former|late)\b/.test(t)) return "other";
  if (/\bmanaging director\b/.test(t) && !new RegExp(`\\bmanaging director\\b[,\\s&/-]+(?:of\\s+)?(?:${NON_INVESTING})\\b|\\b(?:${NON_INVESTING})\\s+managing director\\b`).test(t)) return "senior_investor";
  if (/\bfounders?\b/.test(t) && /\b(investors?|investing|investments?|partner|managing director)\b/.test(t)) return "senior_investor";
  return "other";
}

/** When more than this share of a firm's people have no known role, the count of senior investors is not a number (owner, 2026-12-01). */
export const UNKNOWN_SHARE_LIMIT = 0.3;
export interface SeniorCount { value: number | "unknown"; n: number; senior: number; unknown: number }
export function seniorCount(people: Array<{ seniority: Seniority }>): SeniorCount {
  const n = people.length, unknown = people.filter((p) => p.seniority === "unknown").length, senior = people.filter((p) => p.seniority === "senior_investor").length;
  return { value: n === 0 || senior === 0 || unknown / n > UNKNOWN_SHARE_LIMIT ? "unknown" : senior, n, senior, unknown };   // a firm with people and no senior investor found is "unknown", never 0 (owner, 2026-12-04)
}
