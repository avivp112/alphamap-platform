/** One spelling per country, so "USA", "US" and "United States" are one place on the page and in the filters (owner review 2026-12-02). Pure. Only the abbreviations that are not ambiguous. */
const MAP: Record<string, string> = {
  "us": "United States", "usa": "United States", "u.s.": "United States", "u.s.a.": "United States", "united states of america": "United States", "america": "United States",
  "uk": "United Kingdom", "u.k.": "United Kingdom", "great britain": "United Kingdom", "uae": "United Arab Emirates", "u.a.e.": "United Arab Emirates", "ksa": "Saudi Arabia",
};
export const normCountry = (c: string): string => { const t = (c ?? "").trim(); return MAP[t.toLowerCase()] ?? t; };

/** The places a quote says the firm is based: "based in New York City and Silicon Valley with $7 billion AUM" → ["New York City", "Silicon Valley"]; "based in San Francisco, CA." → ["San Francisco, CA"]. */
export function basedInPlaces(quote: string): string[] {
  const m = /\b(?:based|headquartered|headquarters)\s+in\s+([A-Z][^.;:()]*)/u.exec(quote ?? "");
  if (!m) return [];
  const phrase = m[1].split(/\s+(?:with|where|which|that|as|has|is|are)\b/)[0];
  return phrase.split(/\s+(?:and|&)\s+/).map((x) => x.trim().replace(/[,.]+$/, "")).filter((x) => /^[A-Z]/.test(x));
}
