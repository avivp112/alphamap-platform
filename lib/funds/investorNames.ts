/**
 * lib/funds/investorNames.ts — investor-name keys for the funds project (stage 0). Pure; no I/O.
 *
 * Conservative merge rule (owner, 2026-11-26): names are merged automatically ONLY after case, accents, punctuation and
 * LEGAL suffixes (LLC, L.P., Ltd, Inc, GmbH …) are cleaned. Ventures / Capital / Partners / Fund / Growth are NEVER dropped:
 * "Index Ventures" and "Index Capital" stay two entities, and "Sequoia Capital Fund VII" is not auto-merged into
 * "Sequoia Capital". Everything else is a CANDIDATE pair, listed for a human; the 100–200 most frequent get a manual pass.
 *
 *   exact_key           legal suffixes removed, nothing else. The only key a count is attributed on.
 *   firm_candidate_key  the same name without a trailing fund number / "Fund" — a candidate parent of a fund vehicle. Never merged.
 *   loose_key           also drops generic firm words — only to surface candidate clusters. Never merged.
 *
 * Matching to an entity on Aviv's list is by DOMAIN, or by full name + city — never by name alone (rule 7).
 */

export interface InvestorKey {
  raw: string;
  exact_key: string;
  /** Candidate parent of a fund vehicle ("sequoia capital fund vii" → "sequoia capital"); null when the name has no fund marker. */
  firm_candidate_key: string | null;
  loose_key: string;
  /** Fund number read from the name ("Fund VII" → 7, "Growth VI" → 6), or null. An attribute, not a merge. */
  fund_series: number | null;
}

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15 };
const LEGAL = new Set(["lp", "llp", "llc", "ltd", "limited", "inc", "incorporated", "corp", "corporation", "gmbh", "sa", "ag", "bv", "plc", "co", "sarl", "kg", "ab", "as", "oy", "pte"]);
/** Generic firm words: dropped for loose_key only. */
const GENERIC = new Set(["capital", "ventures", "venture", "partners", "partner", "vc", "fund", "funds", "management", "investments", "investment", "group", "holdings", "advisors", "advisers", "equity", "the", "and"]);

const fold = (s: string): string =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/\bl\s*\.\s*l\s*\.\s*c\b\.?/g, "llc").replace(/\bl\s*\.\s*l\s*\.\s*p\b\.?/g, "llp").replace(/\bl\s*\.\s*p\b\.?/g, "lp")
    .replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function investorKey(raw: string): InvestorKey {
  const toks = fold(raw).split(" ").filter(Boolean);
  while (toks.length > 1 && LEGAL.has(toks[toks.length - 1])) toks.pop();      // legal suffixes only
  const exact = toks.join(" ");
  // candidate parent: strip a trailing fund number and a trailing "fund"
  const p = [...toks];
  let series: number | null = null;
  const last = p[p.length - 1];
  if (p.length > 1 && (ROMAN[last] || /^[0-9]{1,2}$/.test(last))) { series = ROMAN[last] ?? Number(last); p.pop(); if (p[p.length - 1] === "fund" && p.length > 1) p.pop(); }
  else if (p.length > 2 && last === "fund") p.pop();
  const parent = p.join(" ");
  const loose = toks.filter((t) => !GENERIC.has(t)).join(" ") || exact;
  return { raw, exact_key: exact, firm_candidate_key: parent !== exact ? parent : null, loose_key: loose, fund_series: series };
}

/** The registrable host of a website, for domain matching ("https://www.indexventures.com/x" → "indexventures.com"). */
export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const h = new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "");
    return h || null;
  } catch { return null; }
}

/** funding_rounds.lead_investor sometimes holds several names ("A, B; C"). Split on , and ; — but not before a legal suffix ("Bain Capital, LP"). */
export function splitLeadInvestors(s: string | null | undefined): string[] {
  if (!s) return [];
  return s.split(/\s*[,;](?!\s*(?:l\.?p\.?|llc|l\.l\.c\.|inc\.?|ltd\.?|llp|gmbh|limited)(?:\s|,|;|$))\s*/i).map((x) => x.trim()).filter(Boolean);
}

const ORG_WORDS = new Set(["capital", "ventures", "venture", "partners", "fund", "funds", "group", "holdings", "labs", "lab", "studio", "studios", "management", "investments", "investment", "equity", "growth",
  "technologies", "technology", "tech", "bank", "foundation", "institute", "university", "corp", "inc", "ltd", "llc", "lp", "company", "co", "ai", "vc", "angels", "angel", "network", "collective", "combinator",
  "catalyst", "accelerator", "advisors", "associates", "family", "office", "trust", "society", "innovation", "innovations", "digital", "health", "global", "international", "invest", "syndicate", "seed", "round", "square", "ventures",
  // words firms are named with but people rarely carry (2026-11-28: "General Atlantic", "Goldman Sachs", "Thoma Bravo", "Warburg Pincus", "QED Investors" were taken for people)
  "atlantic", "sachs", "bravo", "pincus", "investors", "investor", "hill", "lake", "rock", "stone", "ridge", "peak", "bridge", "gate", "harbor", "harbour", "oak", "pine", "river", "street", "tree", "wave", "wing", "star", "sun", "moon", "sky", "blue", "green", "red", "black", "silver", "iron", "north", "south", "east", "west", "central", "pacific", "first", "advisory", "securities", "bancorp", "trust", "partnership",
  // added 2026-11-28 after Aviv's review of the sample (Grupo Ribera, Newtree Impact, Thiel Fellowship, European Union, Bullinger Enterprises …)
  "grupo", "enterprises", "impact", "fellowship", "union", "ltda", "sa", "gmbh", "ag", "council", "ministry", "agency", "foundation", "network", "fund", "holdings", "group"]);
import { readFileSync } from "fs";
import wordListPath from "word-list";
const ENGLISH_WORDS: Set<string> = (() => { try { return new Set(readFileSync(wordListPath, "utf8").split("\n").map((w) => w.trim().toLowerCase()).filter(Boolean)); } catch { return new Set<string>(); } })();
/** First names that are also dictionary words ("Bill", "Mark", "Jack" …): they do not make a name an organisation. */
const WORDLIKE_FIRST_NAMES = new Set(["bill", "mark", "jack", "frank", "will", "grace", "rich", "rose", "max", "ben", "sam", "tim", "tom", "jim", "ron", "don", "ray", "pat", "art", "rob", "bob", "nick", "rick", "hank", "hunter", "chase", "drew", "jordan", "jon", "dan", "dave", "ken", "lee", "mike", "paul", "peter", "john", "james", "joe", "ian", "eric", "gary", "gene", "glen", "guy", "jay", "joy", "june", "kim", "lance", "lars", "mary", "ned", "otto", "pete", "phil", "ralph", "ross", "roy", "sean", "seth", "stan", "ted", "todd", "troy", "walt", "wade", "wayne", "carl", "cole", "dean", "earl", "gail", "hugh", "jane", "jean", "joan", "karl", "kate", "kurt", "luke", "mack", "nate", "neil", "owen", "sara", "sue", "tara", "van", "vince"]);
const ORG_SUBSTRINGS = /capital|ventur|invest|fund|holding|bio|tech|labs?$|group|partner|asset|manag|bank|trust|corp|compan|foundation|institut|universit|ministr|government|council|agency|authorit|network|angels|collective|studio|equity|advis|consult|systems|software|digital|health|energy|media|games|financ|aviation|farms?$|gestion|startup|tecnolog|hospital|clinic|pharma|motors|industr|logistic|airline|law$|legal|climate|renewable|marine|cars?$|motor|farma|saude|salud|sant[eé]$/i;
/**
 * A name that looks like a private person ("Jane Smith"). Only a HINT. Precision measured on Aviv's review (2026-11-28): the first version called 12 of 20 sampled "individuals" institutions
 * (Cognition Foundry, High Alpha, Coca-Cola HBC …), so: no all-caps token, no organisation substring, no leading "The", and the FIRST name must not be a plain English word (unless it is a known word-like first name).
 * Firms named after people (Kleiner Perkins) still match; the script applies the hint only to rarely-seen names that are not on Aviv's list.
 */
export function looksLikePerson(raw: string): boolean {
  const toks = raw.trim().split(/\s+/);
  if (toks.length < 2 || toks.length > 3) return false;
  if (!toks.every((t) => /^\p{Lu}[\p{L}'’.\-]*$/u.test(t))) return false;
  if (toks.some((t) => /^\p{Lu}{3,}$/u.test(t.replace(/[.\-]/g, "")) || (t.length >= 2 && /^\p{Lu}{2}$/u.test(t)) || /[a-z][A-Z]/.test(t))) return false;   // HBC, IBM, "AB", "AG", "NewGen"
  if (/^the$/i.test(toks[0])) return false;
  if (toks.some((t) => ORG_WORDS.has(t.toLowerCase().replace(/\./g, "")) || ORG_SUBSTRINGS.test(t))) return false;
  const first = toks[0].toLowerCase().replace(/[.']/g, "");
  if (ENGLISH_WORDS.has(first) && !WORDLIKE_FIRST_NAMES.has(first)) return false;
  return true;
}
/** "Business angels", "Business angels (6)": a generic description of who invested, not an entity; it links to nothing. The number in the parentheses is kept as information only. */
export function genericDescription(raw: string): { generic: boolean; count: number | null } {
  const m = /^business angels?(?:\s*\((\d+)\))?$/i.exec(raw.trim());
  return m ? { generic: true, count: m[1] ? Number(m[1]) : null } : { generic: false, count: null };
}
/** Angel networks / syndicates are out of scope for now (owner, 2026-11-26). */
/** "SV Angel" is a seed fund, not a network: only the plural, "angel network/group/investors/syndicate/club" and "business angels" count. */
export const looksLikeAngelGroup = (raw: string): boolean => /\bangels\b|\bangel (network|group|investors?|syndicate|club)\b|\bsyndicate\b|\bbusiness angels?\b/i.test(raw);

export interface Cluster { loose_key: string; exact_keys: string[] }

/** loose_keys shared by two or more different exact_keys: candidate pairs for a human. Never merged. */
export function ambiguousClusters(keys: Iterable<InvestorKey>): Cluster[] {
  const by = new Map<string, Set<string>>();
  for (const k of keys) { if (!by.has(k.loose_key)) by.set(k.loose_key, new Set()); by.get(k.loose_key)!.add(k.exact_key); }
  return [...by].filter(([, s]) => s.size > 1).map(([loose_key, s]) => ({ loose_key, exact_keys: [...s].sort() })).sort((a, b) => b.exact_keys.length - a.exact_keys.length);
}

// ── Stage 0 additions (owner, 2026-11-28; from the first export of names in rounds) ─────────────────────────────

/** Strings that are not an investor at all: "<UNKNOWN>" (the #1 "investor", 165 rounds, 164 as lead), "undisclosed", "existing investors", "13 other investors from HOMMA round" … */
const PLACEHOLDER = [
  /^(the )?<?unknown>?$/i,
  /^(n\/a|none|other|others|unconfirmed|undisclosed|not (disclosed|specified|available|known)|not applicable)$/i,
  /\b(existing|other|private|individual|multiple|various|several|undisclosed|unnamed|anonymous|institutional|strategic|new|current|prior|local|angel|business angel|high[- ]net[- ]worth|public|founding)\s+(investors?|angels?|shareholders?|backers?)\b/i,
  /^\d+\s+(other\s+|more\s+)?(investors?|angels?|companies|strategic)/i,
  /\b(group of investors|investor group|names? (not|redacted)|names redacted|not individually disclosed|not disclosed)\b/i,
  /^(angels|angel investors?|family (&|and) friends|1 more|1 investor|customers?)$/i,
  /^(series [a-z]\+? expansion|senior notes issuance|insolvency administration|community investment round|public shareholders)$/i,
  /\binvestors$/,                                    // lower-case only: "Silicon Valley investors", "Ohio investors" — NOT "QED Investors", "Viking Global Investors"
];
export const looksLikePlaceholder = (raw: string): boolean => PLACEHOLDER.some((re) => re.test(raw.trim()));

const levenshtein = (a: string, b: string, max: number): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let rowMin = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); rowMin = Math.min(rowMin, cur[j]); }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
};

export interface PairInput { raw: string; rounds: number }
export interface CandidatePair { a: string; b: string; reason: "same_loose_key" | "token_prefix" | "parenthetical_alias" | "initialism" | "typo" | "fund_of_firm"; rounds_a: number; rounds_b: number }

/**
 * CANDIDATE pairs for the manual pass over the most frequent names. Never merged automatically (owner, 2026-11-26).
 * Reasons: same loose key (Accel / Accel Partners); one name is a token prefix of the other (Sequoia Capital / Sequoia Capital India);
 * "Andreessen Horowitz (a16z)" ↔ its two halves; an initialism ("IVP" ↔ "Insight Venture Partners"); a one-or-two letter typo ("Andreesen" / "Andreessen");
 * a fund vehicle and its candidate parent ("… Fund VII" ↔ "…").
 */
export function candidatePairs(names: PairInput[]): CandidatePair[] {
  const rows = names.map((n) => ({ ...n, k: investorKey(n.raw) }));
  const byExact = new Map<string, (typeof rows)[number]>();
  for (const r of rows) { const cur = byExact.get(r.k.exact_key); if (!cur || r.rounds > cur.rounds) byExact.set(r.k.exact_key, r); }
  const out = new Map<string, CandidatePair>();
  const add = (x: (typeof rows)[number], y: (typeof rows)[number], reason: CandidatePair["reason"]) => {
    if (x.k.exact_key === y.k.exact_key) return;
    const [p, q] = x.k.exact_key < y.k.exact_key ? [x, y] : [y, x];
    const id = `${p.k.exact_key}|${q.k.exact_key}`;
    if (!out.has(id)) out.set(id, { a: p.raw, b: q.raw, reason, rounds_a: p.rounds, rounds_b: q.rounds });
  };
  const uniq = [...byExact.values()];
  // same loose key / token prefix / typo — inside a bucket of the first token
  const byFirst = new Map<string, typeof uniq>();
  for (const r of uniq) { const t = r.k.exact_key.split(" ")[0]; if (!byFirst.has(t)) byFirst.set(t, []); byFirst.get(t)!.push(r); }
  for (const group of byFirst.values()) {
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const x = group[i], y = group[j];
      if (x.k.loose_key === y.k.loose_key) { add(x, y, "same_loose_key"); continue; }
      const [s, l] = x.k.exact_key.length <= y.k.exact_key.length ? [x, y] : [y, x];
      if (l.k.exact_key.startsWith(s.k.exact_key + " ")) add(x, y, "token_prefix");
    }
  }
  // typos: on the DISTINCTIVE part (loose key) only — "Thrive Capital" / "Tribe Capital" and "Volition" / "Volution" are different firms.
  // One letter apart needs 9+ letters; two letters apart needs 16+ ("Softbank Vision Fund 2" / "… II").
  const long = uniq.filter((r) => r.k.loose_key.length >= 9).sort((a, b) => a.k.loose_key.length - b.k.loose_key.length);
  for (let i = 0; i < long.length; i++) for (let j = i + 1; j < long.length; j++) {
    const x = long[i].k.loose_key, y = long[j].k.loose_key;
    if (y.length - x.length > 2) break;
    if (x[0] !== y[0] || x === y) continue;
    const d = levenshtein(x, y, 2);
    if (d === 1 || (d === 2 && x.length >= 16)) add(long[i], long[j], "typo");
  }
  // parenthetical aliases: "A (B)" ↔ A, B
  for (const r of uniq) {
    const m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(r.raw);
    if (!m) continue;
    for (const part of [m[1], m[2].replace(/^(formerly|now|aka)\s+/i, "")]) {
      const hit = byExact.get(investorKey(part).exact_key);
      if (hit) add(r, hit, "parenthetical_alias");
    }
  }
  // initialisms (3+ words): "insight venture partners" → ivp
  const byInitials = new Map<string, typeof uniq>();
  for (const r of uniq) { const w = r.k.exact_key.split(" "); if (w.length >= 3) { const ini = w.map((t) => t[0]).join(""); if (!byInitials.has(ini)) byInitials.set(ini, []); byInitials.get(ini)!.push(r); } }
  for (const r of uniq) for (const hit of byInitials.get(r.k.exact_key.replace(/\s/g, "")) ?? []) add(r, hit, "initialism");
  // a fund vehicle and its candidate parent
  for (const r of uniq) if (r.k.firm_candidate_key) { const hit = byExact.get(r.k.firm_candidate_key); if (hit) add(r, hit, "fund_of_firm"); }
  return [...out.values()].sort((a, b) => b.rounds_a + b.rounds_b - (a.rounds_a + a.rounds_b));
}
