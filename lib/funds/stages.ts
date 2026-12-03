/**
 * lib/funds/stages.ts — the stages a quote states (owner review 2026-12-02: 5 of 10 firms had a RANGE cut to its first stage). Pure.
 * A range ("Series A through Pre-IPO", "from seed to IPO", "Seed. Venture. Growth.") gives every stage in it; "every / all stages" without bounds is Seed to Growth; "Inception" is Pre-Seed;
 * "Venture" between Seed and Growth is Series A and B; pre-IPO / IPO is the Growth end. Nothing is read into a word that is not a stage ("early-stage" alone is NOT mapped: it is not a stage name).
 */
export const STAGE_ORDER = ["Pre-Seed", "Seed", "Series A", "Series B", "Series C+", "Growth"] as const;
const WORDS: Array<[(typeof STAGE_ORDER)[number], RegExp]> = [
  ["Pre-Seed", /\b(pre[- ]?seed|formation capital|first[- ]checks?|(?<=from\s+)inception(?=\s+(?:to|through)\b)|(?<=stages?\s*[\[:(]?\s*)inception|inception(?=[\s,;·|/&\]-]+seed\b))\b/gi], ["Seed", /\bseed\b(?!\s*(?:round|funding)s?\s*(?:of|at)\b)/gi], ["Series A", /\bseries a\b/gi], ["Series B", /\bseries b\b|(?<=\bseries\s+a\s*(?:,|and|&|\/|or)\s*)b\b(?=\s*(?:\W|$))/gi],
  ["Series C+", /\bseries [c-z]\b/gi], ["Growth", /\b((?<!stages? of\s)growth|pre[- ]?ipo|ipo|expansion|late[- ]stage|(?<=(?:through|to|until)\s+(?:to\s+)?)public markets?)\b/gi],
];
const RANGE = /^\s*[,.;]?\s*(?:through to|through|thru|to|until|up to|[–—-])\s*(?:and\s+)?$/i;

export function stagesFromQuote(quote: string): string[] {
  const q = quote ?? "", idx = new Set<number>(), mentions: Array<{ at: number; end: number; i: number }> = [];
  WORDS.forEach(([, re], i) => { for (const m of q.matchAll(re)) { idx.add(i); mentions.push({ at: m.index!, end: m.index! + m[0].length, i }); } });
  mentions.sort((a, b) => a.at - b.at);
  // a range: two stage words joined by "through / to / –": every stage between them
  for (let k = 0; k + 1 < mentions.length; k++) { const a = mentions[k], b = mentions[k + 1]; if (RANGE.test(q.slice(a.end, b.at))) for (let j = Math.min(a.i, b.i); j <= Math.max(a.i, b.i); j++) idx.add(j); }
  // "Seed. Venture. Growth.": venture between two stage words is the Series A / B stages
  if (/\bseed\b[\s.,;·|/&-]+venture\b[\s.,;·|/&-]+(?:growth|late[- ]stage)\b/i.test(q)) { idx.add(2); idx.add(3); }
  // "every / all stages" without bounds: only when the sentence says the FIRM invests ("We invest at every stage"), not an invitation ("We welcome founders at any stage")
  const investsAtEvery = /\b(?:every|all|any|each)\s+stages?\b/i.test(q) && /\b(?:invest\w*|back(?:s|ing)?|fund(?:s|ing)?|writ(?:e|es|ing))\b/i.test(q);
  if (investsAtEvery && idx.size === 0) for (let j = 1; j < STAGE_ORDER.length; j++) idx.add(j);
  else if (investsAtEvery && idx.size === 1 && idx.has(1)) for (let j = 1; j < STAGE_ORDER.length; j++) idx.add(j);   // "every stage from seed" — open to the end
  return [...idx].sort((a, b) => a - b).map((i) => STAGE_ORDER[i]);
}

/** "early-stage" is a BAND, not a stage (owner, 2026-12-02): it is kept as stage_band = early and never mapped to Seed / Series A. */
export const stageBandFromQuote = (quote: string): "early" | null => (/\bearly[- ]stage\b/i.test(quote ?? "") ? "early" : null);

/** "from <term> to <a stage>" where the term is not a stage word we know ("from idea to Series A"): the range would be cut at its end, so it is FLAGGED, not accepted (owner review 2026-12-02). Returns the unknown term, or null. */
export function unknownRangeStart(quote: string): string | null {
  const m = /\bfrom\s+((?:[a-z][a-z-]*\s+){0,2}[a-z][a-z-]*)\s+(?:to|through)\s+(?:the\s+)?(?:seed|series\s+[a-z]|growth|pre[- ]?ipo|ipo)\b/i.exec(quote ?? "");
  if (!m) return null;
  const term = m[1].trim();
  return WORDS.some(([, re]) => { re.lastIndex = 0; return re.test(`from ${term} to`); }) || /^(the\s+)?(first|earliest)\b/i.test(term) && /first[- ]checks?/i.test(term) ? null : term;
}
