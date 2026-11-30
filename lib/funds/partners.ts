/**
 * lib/funds/partners.ts — who counts as a partner (rule 4, owner 2026-11-26). Pure.
 * Counted: Partner, General Partner, Managing Partner, Founding Partner (and "Co-Founder & Partner"). Kept apart, never counted:
 * Venture Partner, Operating Partner, Advisor, EIR, Scout, Talent / Platform Partner, Principal, Associate. Names must be full names.
 */
export type RoleClass = "partner" | "venture_partner" | "operating_partner" | "eir" | "advisor" | "other" | "unknown";

/** A group label of a team page (a filter or a heading), not a role: "Early", "Investment Team", "All". Its person's role is unknown. */
export const isGroupLabel = (title: string): boolean => /^(all|early|growth|late|seed|investment|investments|investment team|investment all|investing|team|leadership|people|everyone|stage)$/i.test((title ?? "").replace(/[^a-z\s]/gi, " ").replace(/\s+/g, " ").trim());

export function partnerClass(title: string): RoleClass {
  const t = (title ?? "").toLowerCase().replace(/[^a-z0-9&/\-\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return "other";
  if (/\b(emerit[ua]s?|retired|honorary|former|late)\b/.test(t)) return "other";                  // "Partner Emeritus" is not a working partner
  if (/\bpartner(s|ship|ships)? (relations?|success|acceleration|development|management|programs?|engagement|marketing|manager|operations)\b/.test(t) || /\bpartnerships?\b/.test(t)) return "other";   // not the investment side
  // "Partner, <field>" where the field is not investing: capital formation, investor relations, research, platform, talent, marketing, operations, finance, legal, community
  if (/\bpartner\b[,\s&/-]+(?:and\s+)?(?:head of\s+|chief\s+)?(capital formation|investor relations|research|platform|talent|marketing|operations|finance|legal|community)\b/.test(t)) return "other";
  if (/\badvisory partner\b/.test(t)) return "advisor";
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
  const words = (name ?? "").replace(/^(dr|prof|mr|mrs|ms)\.?\s+/i, "").trim().split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w));
  return words.length >= 2 && !/[@\d]/.test(name);
}
