/**
 * lib/funds/partners.ts — who counts as a partner (rule 4, owner 2026-11-26). Pure.
 * Counted: Partner, General Partner, Managing Partner, Founding Partner (and "Co-Founder & Partner"). Kept apart, never counted:
 * Venture Partner, Operating Partner, Advisor, EIR, Scout, Talent / Platform Partner, Principal, Associate. Names must be full names.
 */
export type RoleClass = "partner" | "venture_partner" | "operating_partner" | "eir" | "advisor" | "other";

export function partnerClass(title: string): RoleClass {
  const t = (title ?? "").toLowerCase().replace(/[^a-z0-9&/\-\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return "other";
  if (/\b(emerit[ua]s?|retired|honorary|former|late)\b/.test(t)) return "other";                  // "Partner Emeritus" is not a working partner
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
