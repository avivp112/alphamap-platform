/**
 * lib/funds/quoteFacts.ts — facts that a quote about the firm STATES in passing, read from every quote the firm gave (owner review 2026-12-02: Oak's check size sat in the stages quote,
 * Inovia's and Red Dot's geographies in thesis quotes). Pure. Only what the words say: a check size in dollars next to the word "check(s)", a place named as the origin of the founders / companies it backs.
 */
const AMOUNT = String.raw`\$\s?\d[\d.,]*\s?(?:[KMB]|million|billion|thousand)?`;
/** "Checks ranging from $1M to $100M", "initial checks of $1M-$10M", "first checks in the $10-20M range": the amount as written. */
export function checkSizeFromQuote(quote: string): string | null {
  const m = new RegExp(String.raw`\bchecks?\b[^.$]{0,45}?(${AMOUNT}(?:\s*(?:-|–|—|to)\s*\$?\s?\d[\d.,]*\s?(?:[KMB]|million|billion|thousand)?)?)`, "i").exec(quote ?? "");
  return m ? m[1].replace(/\s+/g, " ").trim().replace(/\s?[–—]\s?/g, "-") : null;
}

const DEMONYM: Record<string, string> = {
  "north american": "North America", "european": "Europe", "israeli": "Israel", "indian": "India", "asian": "Asia", "african": "Africa", "latin american": "Latin America", "canadian": "Canada",
  "chinese": "China", "japanese": "Japan", "british": "United Kingdom", "german": "Germany", "french": "France", "nordic": "Nordics", "southeast asian": "Southeast Asia", "middle eastern": "Middle East",
  "australian": "Australia", "brazilian": "Brazil", "singaporean": "Singapore", "korean": "South Korea",
};
const DEM = Object.keys(DEMONYM).sort((a, b) => b.length - a.length).map((x) => x.replace(/ /g, "\\s+")).join("|");
/** "backs exceptional Israeli founders", "supporting North American and European companies": the places the firm's founders / companies come from. */
export function geographiesFromQuote(quote: string): string[] {
  const out: string[] = [], re = new RegExp(String.raw`\b((?:${DEM})(?:\s*(?:,|and|&)\s*(?:${DEM}))*)\s+(?:[a-z-]+\s+){0,2}(?:founders?|companies|startups|start-ups|entrepreneurs|teams|businesses)\b`, "gi");
  for (const m of (quote ?? "").matchAll(re)) for (const d of m[1].split(/\s*(?:,|and|&)\s*/i)) { const g = DEMONYM[d.trim().toLowerCase().replace(/\s+/g, " ")]; if (g && !out.includes(g)) out.push(g); }
  return out;
}
