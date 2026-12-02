import { isThirdPartyPage } from "./subject.ts";
/**
 * lib/enrichment/people.ts — deterministic, source-grounded helpers for
 * founders and leadership.
 *
 *   - foundersFromText(): "GoCo.io, Inc. was founded in 2015 by Jason J.
 *     Wang, Michael Gugel, and Nir Leibovich." The company must be the
 *     sentence's SUBJECT — "Rival X, founded by John Doe, competes with
 *     Gladia" names Gladia but not Gladia's founders. A sentence starting
 *     "It/The company was founded by" counts only on a page whose own title
 *     or URL names the company.
 *   - personMentionedIn(): a name appears in some text (accents, middle
 *     names/initials ignored) — used to require that a founder discovered
 *     from a LinkedIn headline is also named somewhere in the research.
 *   - cleanPeople(): drops entries without a surname ("Shannon") and
 *     duplicates of the same person.
 */

import * as cheerio from "cheerio";
import { namesCompany } from "./headcount";
import { samePersonName } from "./linkedin";
import { MAJOR_CITIES } from "./majorCities";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const NAME_RE = /^[A-Z][\p{L}'’.-]*(?:\s+[A-Z][\p{L}'’.-]*){1,3}$/u;
const NOT_A_PERSON = /\b(inc|llc|ltd|corp|capital|ventures|partners|labs|technologies|university|group|holdings|fund|foundation|team|engineers|google|microsoft|amazon|meta|apple|money|bank|banking|payments?|finance|financial|media|systems|software|digital|global|networks?|solutions|studios?|games|investments?|management|consulting|insurance|healthcare|health|medical|imaging|pharma|pharmaceuticals?|therapeutics|biotech|electric|electronics|industries|motors|energy|robotics|aerospace|semiconductors?|instruments|devices)\b/i;
// Sentence words that end up glued to a name when a sentence break is
// missed ("Mark Spera.  However").
const NOT_A_NAME_TOKEN = new Set(["however", "the", "and", "but", "this", "its", "their", "while", "after", "before", "since", "today", "also", "together", "both", "who", "which"]);

/** A sentence word glued to a name, or a whole word ending a sentence ("Spera."). */
function badNameToken(t: string): boolean {
  if (NOT_A_NAME_TOKEN.has(t.toLowerCase().replace(/[.,]$/, ""))) return true;
  return /^\p{L}{3,}\.$/u.test(t) && !/^(Prof|Mrs)\.$/.test(t);
}

/** A person's name: 2-4 capitalized tokens, no organisation words, no sentence words. */
/** An organisation, not a person ("GE Healthcare", "Elbit Medical Imaging"). */
export const isOrganisationName = (name: string) => NOT_A_PERSON.test(name);

/**
 * A headline or a phrase, not a name (owner, 2026-11-27: Altshare's "TEAMS ARE GETTING LEANER", taken from a page's heading): three or more words written in capitals only, or a function word of a sentence
 * ("are", "is", "the", "to", "of"...) among three words or more. "JJ Wang" (one group of capitals) and "Anne-Marie Dupont" are names.
 */
const FUNCTION_WORDS = new Set(["are", "is", "was", "were", "be", "been", "being", "to", "of", "for", "with", "from", "our", "we", "you", "your", "how", "why", "what", "when", "that", "these", "those", "into", "than", "getting", "becoming", "meet", "about"]);
// The words of a page's buttons and links ("Read More", "Learn More", "View All", "Sign Up"): a name made of these alone is a link's text, not a person (owner, 2026-12-02: Kindbody's founder "Read More").
const UI_WORDS = new Set(["read", "more", "learn", "view", "click", "here", "all", "see", "show", "sign", "up", "log", "in", "contact", "us", "about", "menu", "home", "share", "apply", "join", "follow", "next", "previous", "back", "page", "top", "close", "open", "get", "started", "start", "now", "today", "download", "subscribe", "full", "story"]);
export function isHeadlinePhrase(name: string): boolean {
  const tokens = name.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2 && tokens.every((t) => UI_WORDS.has(t.toLowerCase().replace(/[.,]$/, "")))) return true;
  const caps = tokens.filter((t) => t.length >= 3 && /\p{L}/u.test(t) && t === t.toUpperCase());
  if (caps.length >= 3) return true;   // a name in capitals ("ALEX KRAUS") is a name: three words in capitals are a headline
  return tokens.length >= 3 && tokens.some((t) => FUNCTION_WORDS.has(t.toLowerCase().replace(/[.,]$/, "")));
}

const PARTICLES = new Set(["van", "von", "der", "den", "de", "da", "di", "du", "del", "della", "dos", "das", "do", "la", "le", "al", "el", "bin", "ibn", "ben", "bar", "ter", "ten", "y", "e", "af", "av", "st", "mc", "mac", "o"]);
/**
 * Why a string is not a person's name, or null (owner, 2026-12-02: the check of a founder's name is general, not one string — "Read More" was the case that showed the gap). Four tests, each a reason:
 *  - a symbol or a digit in a word ("Team 2", "Q&A", "Sales@x");
 *  - a word in lower case that is not a name particle ("van", "bin", "de la"): a phrase, not a name;
 *  - the words of a page's buttons or links alone ("Read More", "Sign Up"), three words in capitals, or a function word in a name of three words or more (isHeadlinePhrase);
 *  - an organisation word (NOT_A_PERSON) or a sentence word glued to the name (badNameToken).
 * What no word list can say is whether a string that passes is a person: for that, a name repeated for different companies in one batch is listed (namesRepeatedAcrossCompanies) and a founder must be grounded in a source's sentence.
 */
export function personNameProblem(name: string): string | null {
  const tokens = name.trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return "one word";
  if (tokens.some((t) => /[\d@#&:;()\[\]{}<>|/\\=+*_~^%$]/.test(t))) return "a symbol or a digit";
  if (tokens.some((t) => /^\p{Ll}/u.test(t) && !PARTICLES.has(t.toLowerCase().replace(/\.$/, "")))) return "a word in lower case";
  if (isHeadlinePhrase(name)) return "the words of a button, a headline or a sentence";
  if (NOT_A_PERSON.test(name) || tokens.some(badNameToken)) return "an organisation word or a sentence word";
  return null;
}

/** The same "name" given as a founder of two or more different companies of one batch: a button, a heading or a name every site prints (a real serial founder is listed too, for a look, never removed by this). */
export function namesRepeatedAcrossCompanies(rows: Array<{ company: string; name: string }>): Array<{ name: string; companies: string[] }> {
  const by = new Map<string, Set<string>>();
  for (const r of rows) { const k = r.name.toLowerCase().replace(/\s+/g, " ").trim(); if (!k) continue; (by.get(k) ?? by.set(k, new Set()).get(k)!).add(r.company); }
  return [...by].filter(([, cs]) => cs.size >= 2).map(([name, cs]) => ({ name, companies: [...cs] }));
}

export function looksLikePersonName(p: string): boolean {
  return NAME_RE.test(p) && !NOT_A_PERSON.test(p) && !p.split(/\s+/).some(badNameToken) && !isHeadlinePhrase(p);
}

/**
 * A founder's title stands only on what the founder's quote says (owner, 2026-11-27: Candi Solar's "BOD, Executive Management" on "Founded in 2018 by Nishant, Fabio and Philippe"). The parts of the title
 * (split at "&", ",", "/", "and") that the quote does not write are dropped; a title with nothing left is "Co-founder" (or "Founder" when the title said so and no "co" stands in it). No quote: the title as it is.
 */
export function founderTitleFromQuote(title: string | null | undefined, quote: string | null | undefined): string | null | undefined {
  if (!title || !quote || quote.trim().length < 10) return title;
  const parts = title.split(/\s*(?:&|,|\/|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);
  const kept = parts.filter((x) => /^(?:co-?\s?)?founders?$/i.test(x) || roleRegex(x).test(quote));
  if (kept.length === parts.length) return title;
  if (kept.length) return kept.join(" & ");
  return /co-?\s?found/i.test(title) || !/\bfounder\b/i.test(title) ? "Co-founder" : "Founder";
}
const SUBJECT_GAP_WORDS = new Set(["was", "is", "were", "has", "been", "originally", "officially", "which", "that", "first", "initially", "a", "an", "the"]);

function sentencesOf(text: string): string[] {
  // A period after a single-letter initial ("Jason J. Wang") is not a sentence end.
  return text.split(/(?<=[\p{Ll}\d)"”]{2}[.!?])\s+(?=[A-Z"“])|\n+/u).map((x) => x.trim()).filter(Boolean);
}

function namesAfterBy(rest: string): string[] {
  const list = rest
    .replace(/\([^)]*\)/g, "")
    .split(/\b(?:in|on|back in|during)\s+(?:\d{4}|[A-Z][a-z]+ \d{4})\b|[;:]|\bto\b|\bwho\b|\bwith the\b|\bas\s+(?:an?|the)\b|\bthat\b|\bwhich\b/)[0];
  // The names run until the first item that is not one: "founded by A and
  // B, raised $8M ... angel investors C, D" are A and B — not C and D
  // (huskeys.io, 2026-10-18: a missed sentence break made the angels founders).
  const names: string[] = [];
  for (const raw of list.split(/,\s*(?:and\s+)?|\s+and\s+|\s*&\s*/)) {
    let part = raw.trim().replace(/[.,]+$/, "");
    // "Cyberstarts' Gili Raanan": someone of another organisation (an investor's
    // partner), named in passing — not a founder (eval run, 2026-10-29).
    if (/^\p{Lu}[\p{L}\d.&-]*['’]s?\s+\p{Lu}/u.test(part)) continue;
    // "OpenAI CTO Mira Murati": a role at another organisation in front of the name.
    part = part.replace(ORG_ROLE_PREFIX_RE, "");
    const name = cleanPersonName(part);
    // "…founded by A and B, Los Angeles": a place after the names, not a person (Apex, 2026-10-29).
    if (isPlaceName(name)) continue;
    if (!looksLikePersonName(name)) break;
    names.push(name);
  }
  return names.slice(0, 5);
}

// "former OpenAI CTO", "Google DeepMind researcher": an organisation and a role in front of a name.
const ORG_ROLE_PREFIX_RE = /^(?:(?:former|ex-?)\s+)?(?:\p{Lu}[\p{L}\d.&-]*\s+){1,3}(?:ceo|cto|coo|cfo|cmo|cpo|chief \w+ officer|vp|head of \w+|researcher|engineer|executive|director|partner|founder|co-?founder)\s+(?=\p{Lu})/iu;

/** A city name ("Los Angeles", "San Francisco"), never a person. */
function isPlaceName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return MAJOR_CITIES.has(n) || /^(new york|silicon valley|bay area|tel aviv|london|berlin|paris)\b/.test(n);
}

// A role or relation written in front of a name: "CEO Adi Tatarko",
// "her husband Alon Cohen", "Dr. Reece Akhtar", "⚡ Roland Ligtenberg".
const NAME_PREFIX_RE = /^(?:(?:ceo|cto|coo|cfo|cmo|cpo|cro|president|chairman|chairwoman|chair|co-?\s?founder|founder|dr|mr|mrs|ms|prof|sir)\.?,?\s+)+/i;

/** The person's name alone: no leading symbols, titles or lowercase words. */
export function cleanPersonName(name: string): string {
  // Invisible format characters (a right-to-left mark from a Hebrew page:
  // "Yonatan Boguslavsky\u200F", 2026-10-20) are never part of a name.
  let n = name.replace(/\p{Cf}/gu, "").replace(/^[^\p{L}]+/u, "").trim();
  // A name with a dash is one name ("Osama Al-Raee" written "Osama Al — Raee"), and what a sentence puts after the name ("…, Chief Executive Officer and Co-Founder of Lendo, said:") is not part of it (owner, 2026-11-24: Lendo).
  n = n.replace(/\b(Al|El|Abu|Abd|Ibn|Bin)\s*[–—]\s*(?=\p{Lu})/gu, "$1-");
  { const cut = n.search(/:|,\s+(?=(?:[\p{L}'’.-]+\s+){2,}|\p{L}+\s+said)/u); if (cut > 0 && n.slice(0, cut).trim().split(/\s+/).length >= 2) n = n.slice(0, cut).trim(); }
  for (let i = 0; i < 3; i++) {
    const before = n;
    n = n.replace(NAME_PREFIX_RE, "").replace(/^(?:\p{Ll}[\p{L}'’-]*\s+)+(?=\p{Lu})/u, "").trim();
    // A function word glued to the front ("As Karim Nour") and a role fragment glued to the end ("Karim Nour Co", "… CEO") are not part of a name (owner, batch 7: Kashat).
    n = n.replace(/^(?:as|the|by|and|meet|with|from|also|said|says|told|according|our|his|her)\s+(?=\p{Lu}\p{L}+\s+\p{Lu})/iu, "");
    n = n.replace(/^(\p{Lu}[\p{L}'’.-]*(?:\s+\p{Lu}[\p{L}'’.-]*)+?)\s+(?:Co|CEO|CTO|CFO|COO|Founder|Co-?founder|President|Chairman|Chair)$/u, "$1");
    if (n === before) break;
  }
  return n.replace(/[\s,;]+$/, "");
}

const ROLE_WORDS = new Set([
  "co", "cofounder", "founder", "founders", "ceo", "cto", "coo", "cfo", "cmo", "cpo", "cro", "chief", "officer", "executive",
  "chairman", "chairwoman", "chair", "president", "vp", "vice", "head", "lead", "director", "managing", "general", "group",
  "global", "technical", "technology", "engineering", "product", "operations", "board", "member", "partner", "and", "of", "the", "at",
]);

/**
 * A founder's title that names another organisation ("Founder of BellQR",
 * "Founder Artu Capital") describes a different company — it becomes plain
 * "Founder"/"Co-founder". Role words and this company's own name are kept.
 */
export function cleanFounderTitle(title: string | null | undefined, companyName: string): string | null | undefined {
  if (!title) return title;
  const t = title.replace(/\([^)]*\)/g, " ").replace(/[\s,;]+$/, "").trim();
  if (!/founder/i.test(t)) return t;
  const rest = t.split(/[^\p{L}\p{N}.]+/u).filter(Boolean)
    .filter((w) => !ROLE_WORDS.has(w.toLowerCase().replace(/\.$/, "")))
    .join(" ");
  if (!rest || namesCompany(rest, companyName)) return t;
  return /co-?\s?founder/i.test(t) ? "Co-founder" : "Founder";
}

export function foundersFromText(
  text: string,
  companyName: string,
  page?: { url: string; title?: string },
): Array<{ name: string; title: string }> {
  const out: Array<{ name: string; title: string }> = [];
  const pageIsAboutCompany = !!page && (namesCompany(page.url, companyName) || (!!page.title && namesCompany(page.title, companyName)));
  const sentences = sentencesOf(text);
  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i];
    const m = sentence.match(/\b(co-?\s?founded|founded)\b([^.]{0,40}?)\bby\s+(.+)$/i);
    if (!m) continue;
    const before = sentence.slice(0, m.index);
    let subjectOk = false;
    if (/^(it|the company|the startup|the firm|the business)\s*$/i.test(before.trim().replace(/\s+(was|is|were|has been)$/i, ""))) {
      // "It" is whatever the previous sentence was about: after "Dropbox is a
      // file hosting service.", "It was founded by Drew Houston" is Dropbox's.
      const antecedent = (sentences[i - 1] ?? "").match(/^([A-Z][\p{L}\d.&'’-]*(?:\s+[A-Z][\p{L}\d.&'’-]*){0,3})(?:\s+(?:is|was|has|had|offers|provides|became|builds|makes)\b|,)/u)?.[1];
      subjectOk = pageIsAboutCompany && (!antecedent || namesCompany(antecedent, companyName) ||
        /^(The|Its|Their|This|Our|Today|Now|Since|In|Last|Earlier|Recently|However|Additionally|Meanwhile|Currently|Previously|Founded|Based|Headquartered)\b/.test(antecedent));
    } else {
      // The company name must end right before "<was|is|...> founded".
      const words = fold(before)
        .replace(/\.(io|com|ai|co|org|net)\b/gi, " ")
        .replace(/\b(inc|llc|ltd|corp)\b\.?/gi, " ")
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .split(/\s+/).filter(Boolean);
      while (words.length && SUBJECT_GAP_WORDS.has(words[words.length - 1].toLowerCase())) words.pop();
      const n = fold(companyName).replace(/\b(inc|llc|ltd|corp)\b\.?/gi, " ").split(/[^\p{L}\p{N}]+/u).filter(Boolean).length;
      subjectOk = n > 0 && words.length >= n && namesCompany(words.slice(-n).join(" "), companyName);
    }
    if (!subjectOk) continue;
    const title = /co-?\s?founded/i.test(m[1]) ? "Co-founder" : "Founder";
    for (const name of namesAfterBy(m[3])) {
      if (!out.some((o) => samePersonName(o.name, name))) out.push({ name, title });
    }
  }
  return out;
}

/**
 * Names a "founded by" sentence gives that the extraction did not — reported,
 * never added (owner, 2026-10-29: a founder comes only from the extraction,
 * with its evidence, like every field).
 */
export function founderNamesNotExtracted(
  extracted: Array<{ name?: string | null } | null | undefined>,
  sources: Array<{ url: string; title?: string; content: string }>,
  companyName: string,
): string[] {
  const out: string[] = [];
  for (const src of sources) {
    for (const f of foundersFromText(src.content, companyName, { url: src.url, title: src.title })) {
      if (extracted.some((x) => x?.name && samePersonName(x.name, f.name))) continue;
      if (!out.some((t) => samePersonName(t, f.name))) out.push(f.name);
    }
  }
  return out;
}

export function personMentionedIn(name: string, text: string): boolean {
  const tokens = fold(name).toLowerCase().split(/[^a-z]+/).filter((t) => t.length > 1);
  if (tokens.length < 2) return false;
  const first = tokens[0], last = tokens[tokens.length - 1];
  return new RegExp(`\\b${first}\\b[^a-z]+(?:[a-z.]+[^a-z]+){0,2}${last}\\b`).test(fold(text).toLowerCase());
}

/**
 * Drops entries without a surname and folds duplicates of the same person
 * ("Mitchell Stewart" / "Mitch Stewart", "Albert Sebag" / "Albert Sebago")
 * into the first one, filling its empty fields from the duplicate.
 */
export function cleanPeople<T extends { name: string }>(people: T[]): T[] {
  const out: T[] = [];
  for (const raw of people) {
    const p = raw?.name ? { ...raw, name: cleanPersonName(raw.name) } : raw;
    if (!p?.name || fold(p.name).trim().split(/\s+/).filter((t) => /\p{L}{2,}/u.test(t)).length < 2) continue;
    // "Mark Spera.  However", "Virgin Money" — not a person's name.
    if (personNameProblem(p.name)) continue;
    const same = out.find((o) => samePersonName(o.name, p.name));
    if (same) {
      for (const [k, v] of Object.entries(p)) {
        const cur = (same as Record<string, unknown>)[k];
        if ((cur === undefined || cur === null || cur === "") && v !== undefined && v !== null && v !== "") (same as Record<string, unknown>)[k] = v;
      }
      continue;
    }
    out.push({ ...p });
  }
  return out;
}

/**
 * A leadership entry needs a real role (owner's review, 2026-10-26: BETA got
 * "Joe Pagett — Employee (Department/Title not specified)"). No role, or a
 * placeholder / non-leadership one, and the person is not listed.
 */
/** Titles that are a CEO's or a CFO's in another language (owner, round 10): Geschäftsführer, Directeur Général, Diretor-Presidente, Prezes Zarządu; Dyrektor Finansowy, Diretor Financeiro, Directeur Financier, Finanzvorstand. */
export const CEO_EQUIVALENT = /(?<![\p{L}])(?:gesch(?:ä|a)ftsf(?:ü|u)hrer(?:in)?|directeur(?:\s+g(?:é|e)n(?:é|e)ral)|directrice\s+g(?:é|e)n(?:é|e)rale|diretor(?:a)?[-\s]presidente|presidente\s+executiv[oa]|director(?:a)?\s+general|gerente\s+general|prezes(?:\s+zarz(?:ą|a)du)?|dyrektor\s+generalny|amministratore\s+delegato|algemeen\s+directeur|directeur-bestuurder)(?![\p{L}])/iu;
export const CFO_EQUIVALENT = /(?<![\p{L}])(?:dyrektor\s+finansow[yi]|diretor(?:a)?\s+financeir[oa]|directeur(?:\s+financier)|directrice\s+financi(?:è|e)re|finanzvorstand|finanzchef(?:in)?|gesch(?:ä|a)ftsf(?:ü|u)hrer\s+finanzen|director(?:a)?\s+financier[oa]|direttore\s+finanziario|financieel\s+directeur)(?![\p{L}])/iu;
const EQUIVALENT_TITLE = new RegExp(`${CEO_EQUIVALENT.source}|${CFO_EQUIVALENT.source}`, "iu");
/** The title with the English one named beside the original: "Geschäftsführer" → "CEO (Geschäftsführer)". */
export function canonicalTitle(role: string): string {
  if (CEO_EQUIVALENT.test(role) && !/\bceo\b/i.test(role)) return `CEO (${role.trim()})`;
  if (CFO_EQUIVALENT.test(role) && !/\bcfo\b/i.test(role)) return `CFO (${role.trim()})`;
  return role;
}

export function isLeadershipRole(role: string | null | undefined): boolean {
  // A CLOSED list (owner, 2026-11-09, after the Orq "Tech Lead" and "Head of" entries): C-level, President,
  // Founder / Co-founder, General Manager, Managing Director, VP / SVP / EVP. Lead, Manager, Director (other than
  // Managing Director), Head of and anything else are not leaders. The board is kept apart (roleAtCompany).
  const r = (role ?? "").trim();
  if (!r) return false;
  if (/\b(not specified|unspecified|unknown|n\/a|none|employee|staff|team member|member of|intern|contractor|volunteer|student|candidate)\b/i.test(r)) return false;
  if (/\bchief\s+of\s+staff\b/i.test(r) && !/\b(ceo|cto|cfo|coo|founder|president)\b/i.test(r)) return false;
  // A VP of corporate affairs, communications or investor relations is a support function, not senior management (owner, batch 8: Kry's "VP Corporate Affairs").
  if (/\b(?:vp|svp|evp|vice[- ]president)\b[^;]{0,14}\b(?:(?:corporate|public|government|external|regulatory)\s+affairs|communications|public\s+relations|investor\s+relations)\b/i.test(r) && !/\b(ceo|cto|cfo|coo|founder|president\b(?!.*affairs))/i.test(r.replace(/vice[- ]president/gi, ""))) return false;
  // A past role is no leadership (owner, round 10: TymeBank "CEO (former TymeBank CEO)"), and "Founder" alone is not a management title: founders have their own field.
  if (/\b(former|formerly|ex-|outgoing|retired|stepped down)\b/i.test(r)) return false;
  if (!(/\b(ceo|cto|cfo|coo|cmo|cpo|cro|cio|ciso|cdo|cso|cco|clo|chro|cxo|chief\b|president|general manager|managing director|vp|svp|evp|vice[- ]president)\b/i.test(r) || EQUIVALENT_TITLE.test(r))) return false;
  return EQUIVALENT_TITLE.test(r) || /\b(ceo|cto|cfo|coo|cmo|cpo|cro|cio|ciso|cdo|cso|cco|clo|chro|cxo|chief\b[\p{L} &,-]{0,40}\bofficer|president|founders?|co-?\s?founders?|general manager|managing director|vp|svp|evp|vice[- ]president)\b/iu.test(r);
}

/**
 * A "founder" whose bio says they were hired or appointed, and nothing
 * about founding (GreyNoise's "Ash Devata, CEO — was hired as CEO"), is
 * leadership, not a founder. A plain "CEO" title alone proves nothing —
 * founders are often listed by their current role.
 */
export function isFounderEntry(p: { title?: string | null; bio?: string | null }): boolean {
  if (/found/i.test(`${p.title ?? ""} ${p.bio ?? ""}`)) return true;
  return !/\b(hired|appointed|was named|named as|promoted|joined|brought in|took over|succeed(?:s|ed)?)\b/i.test(p.bio ?? "");
}

// ── Founders must be grounded ────────────────────────────────────────────────
// 2026-10-18 (huskeys.io): the extraction listed six ANGEL INVESTORS as the
// company's founders — the funding announcement introduced each one as
// "co-founder of Talon", "founder of Microsoft for Startups"... and
// cleanFounderTitle() then turned "Co-founder of Talon" into "Co-founder".
// The real founders, named in the same article, were two other people.
// Rule: a founder stays only when some source states that they founded THIS
// company; anyone named among the investors is never a founder.

// The founder words of the languages the owner named (round 10): English, Spanish/Portuguese, Polish, French, German, Dutch, Italian in Latin letters; Arabic, Chinese/Japanese, Hebrew
// in their own scripts. "Founding engineer / member / team / partner" and "Founder's office" are not founders.
const FOUNDER_LATIN = "co-?\\s?founders?|founders?|co-?\\s?fundador(?:a|es|as)?|fundador(?:a|es|as)?|założyciel(?:ka|e)?|współzałożyciel(?:ka|e)?|co-?fondateur(?:rice)?|fondateur(?:rice)?|gründer(?:in)?|mitgründer(?:in)?|medeoprichter(?:s)?|oprichter(?:s)?|co-?fondatore|cofondatrice|fondatore|fondatrice|co-?founded|founded|cofounded";
const FOUNDER_SCRIPTS = "مؤسس(?:ة)?(?:\\s+مشارك)?|共同創業者|共同創設者|創業者|創設者|創始人|联合创始人|מייסד(?:ת|ים|ות)?(?:\\s+שותף)?";
const FOUNDER_WORD_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${FOUNDER_LATIN})(?![\\p{L}\\p{N}])(?![’']s\\s+office)|${FOUNDER_SCRIPTS}`, "giu");
/** A title that makes someone a founder of the company it stands beside (not "Founding engineer", not "Founder's office"). */
export const hasFounderWord = (text: string): boolean => new RegExp(FOUNDER_WORD_RE.source, "iu").test(text);
// "founder of Talon", "co-founder and CEO of Descope", "founded Demisto"
const FOUNDER_OF_OTHER_RE = /\b(?:co-?\s?founders?|founders?)(?:\s+(?:and|&)\s+(?:former\s+)?[\p{L}-]+)?\s+(?:of|at)\s+((?:[A-Z][\p{L}\d.&'’-]*)(?:\s+(?:[A-Z][\p{L}\d.&'’-]*|for|of))*)|\b(?:co-?\s?founded|founded|cofounded)\s+((?:[A-Z][\p{L}\d.&'’-]*)(?:\s+(?:[A-Z][\p{L}\d.&'’-]*|for|of))*)/gu;
const INVESTOR_WORD_RE = /\b(angels?|investors?|invested|investing|backed|backers?|participation|participated|led by|led the|round included|joined the round)\b/gi;

export interface FounderSource { content: string; title?: string; url: string; source_type?: string }

export type FounderDropReason = "founder_is_investor" | "founder_not_grounded";

function positions(re: RegExp, s: string): number[] {
  const out: number[] = [];
  for (const m of s.matchAll(new RegExp(re.source, re.flags))) out.push(m.index ?? 0);
  return out;
}

/** Character position of the person's name in the sentence, or -1. */
function nameIndex(name: string, sentence: string): number {
  const tokens = fold(name).toLowerCase().split(/[^a-z]+/).filter((t) => t.length > 1);
  if (tokens.length < 2) return -1;
  const m = new RegExp(`\\b${tokens[0]}\\b[^a-z]+(?:[a-z.]+[^a-z]+){0,2}${tokens[tokens.length - 1]}\\b`).exec(fold(sentence).toLowerCase());
  return m ? m.index : -1;
}

/**
 * One sentence states that `name` founded `companyName`: a founder word near
 * the name that is not "founder of <another company>", with no investor word
 * between them, in a sentence that names the company — or anywhere on the
 * company's own website.
 */
export function sentenceGroundsFounder(sentence: string, name: string, companyName: string, onOwnSite: boolean): boolean {
  const at = nameIndex(name, sentence);
  if (at < 0) return false;
  if (!onOwnSite && !namesCompany(sentence, companyName)) return false;
  // Blank out "founder of <Other>" phrases, keeping positions intact.
  const masked = sentence.replace(FOUNDER_OF_OTHER_RE, (whole, org1?: string, org2?: string) => {
    const org = org1 ?? org2 ?? "";
    return namesCompany(org, companyName) ? whole : " ".repeat(whole.length);
  });
  const investorAt = positions(INVESTOR_WORD_RE, masked);
  return positions(FOUNDER_WORD_RE, masked).some((f) => {
    if (Math.abs(f - at) > 120) return false;
    const [lo, hi] = f < at ? [f, at] : [at, f];
    return !investorAt.some((i) => i > lo && i < hi);
  });
}

// ── Founders from a team or about page (owner, round 10): a full name shown with the title Founder / Co-founder, in any of the languages above ──
const CARD_NAME = /^((?:\p{Lu}[\p{L}'’.-]+)(?:\s+(?:(?:de|da|do|dos|das|del|van|von|der|den|bin|al|el|la|di|du|ibn)\s+)?\p{Lu}[\p{L}'’.-]+){1,3})$/u;
const stripMarkdown = (line: string) => line.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#*_`>|]+/g, " ").replace(/\s+/g, " ").trim();
/** "Founder of <another company>", "Co-founder at Y": the title belongs to a company that is not ours. */
function founderOfAnother(title: string, companyName: string): boolean {
  const m = title.match(new RegExp(`(?:${FOUNDER_LATIN}|${FOUNDER_SCRIPTS})(?:\\s*(?:and|&|und|y|e|et|i)\\s*[\\p{L}-]+)?\\s+(?:of|at|de|du|von|van|di|em|w|של)\\s+(\\p{Lu}[\\p{L}\\d.&'’-]*(?:\\s+\\p{Lu}[\\p{L}\\d.&'’-]*){0,3})`, "iu"));
  return !!m && !namesCompany(m[1], companyName);
}
const personName = (raw: string): string | null => {
  const t = stripHonorific(stripMarkdown(raw)).replace(/[,:;–—-]+$/, "").trim();
  if (!CARD_NAME.test(t)) return null;
  const name = cleanPersonName(t);
  return name && fold(name).split(/\s+/).filter((x) => /\p{L}{2,}/u.test(x)).length >= 2 && looksLikePersonName(name) ? name : null;
};

/**
 * Who a page of the company's own site presents as a founder: "Name — Co-founder & CEO" on one line, or the name alone on a line and the title on the next. Full names only; the title
 * must hold a founder word and must not be "founder of <another company>". Each comes with the line(s) it stands in, as its quote.
 */
export function foundersFromCards(text: string, companyName: string): Array<{ name: string; title: string; quote: string }> {
  const out: Array<{ name: string; title: string; quote: string }> = [];
  const lines = text.split(/\n+/).map(stripMarkdown).filter(Boolean);
  const add = (name: string, title: string, quote: string) => {
    if (!hasFounderWord(title) || founderOfAnother(title, companyName)) return;
    if (/\b(?:said|says)\b|:\s*$/i.test(title)) return;   // a sentence of a quote, not a title
    if (!out.some((o) => samePersonName(o.name, name))) out.push({ name, title: title.slice(0, 80), quote: quote.slice(0, 240) });
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Name and title on one line.
    // A hyphen inside a word ("Al-Raee") does not separate the name from the title; a spaced hyphen does (owner, 2026-11-24: Lendo).
    const same = line.replace(/\b(Al|El|Abu|Abd|Ibn|Bin)\s*[–—]\s*(?=\p{Lu})/gu, "$1-").match(/^(.{3,60}?)(?:\s*[,|:–—]\s*|\s+-\s+)(.{3,100})$/u);
    if (same) { const n = personName(same[1]); if (n) { add(n, same[2], line); continue; } }
    // The name alone, the title right below.
    const n = personName(line);
    if (n && lines[i + 1] && lines[i + 1].length <= 100 && !personName(lines[i + 1])) add(n, lines[i + 1], `${line}\n${lines[i + 1]}`);
  }
  return out;
}

/**
 * How many people a team page of the company's own site shows: a full name with a role line (a card). A floor, not the headcount: the page may show only part of the team.
 * Four cards or more; fewer is not a team page.
 */
const ROLE_LINE = /\b(ceo|cto|coo|cfo|cmo|cpo|chief|founder|co-?founder|president|vp|head|director|manager|lead|engineer|developer|designer|scientist|analyst|researcher|officer|partner|advisor|sales|marketing|product|operations|finance|support|success|counsel|consultant|specialist|architect)\b/i;
export function teamPeopleCount(text: string): { count: number; quote: string } | null {
  const lines = text.split(/\n+/).map(stripMarkdown).filter(Boolean);
  const seen = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const same = lines[i].match(/^(.{3,60}?)(?:\s*[,|:–—]\s*|\s+-\s+)(.{3,80})$/u);
    const name = same ? personName(same[1]) : personName(lines[i]);
    const title = same ? same[2] : lines[i + 1] ?? "";
    if (name && title.length <= 100 && ROLE_LINE.test(title) && !ROLE_LINE.test(name)) seen.add(name.toLowerCase());
  }
  return seen.size >= 4 ? { count: seen.size, quote: `${seen.size} people with a name and a role are shown on the page` } : null;
}

/** "<Name>, founder of <our company>" in a sentence of an article (any allowed source). */
export function foundersFromMentions(text: string, companyName: string): Array<{ name: string; title: string; quote: string }> {
  const out: Array<{ name: string; title: string; quote: string }> = [];
  for (const s of sentencesOf(text)) {
    // "Sherlok founder Adam Grocke explains…": the company's own name, then the title, then the person (owner, round 10: Sherlok).
    const nameRe = companyName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    for (const m of s.matchAll(new RegExp(`\\b${nameRe}\\s+((?:co-?\\s?)?founders?)\\s*,?\\s+`, "giu"))) {
      const nm = s.slice(m.index! + m[0].length).match(/^(\p{Lu}[\p{L}'’.-]+(?:\s+\p{Lu}[\p{L}'’.-]+){1,2})/u);
      const name = nm ? personName(nm[1]) : null;
      if (name && !out.some((o) => samePersonName(o.name, name))) out.push({ name, title: /co-?\s?founder/i.test(m[1]) ? "Co-founder" : "Founder", quote: s.slice(0, 240) });
    }
    for (const m of s.matchAll(/(\p{Lu}[\p{L}'’.-]+(?:\s+\p{Lu}[\p{L}'’.-]+){1,3})\s*,?\s+(?:the\s+)?((?:co-?\s?)?founders?(?:\s*(?:and|&)\s*[\p{L}-]+(?:\s+officer)?)?)\s+(?:of|at)\s+(\p{Lu}[\p{L}\d.&'’-]*(?:\s+\p{Lu}[\p{L}\d.&'’-]*){0,3})/gu)) {
      // A sentence-opening word glued to the name ("Said Ann Lee", "According Ann Lee") is not part of it.
      const lead = new Set(["said", "says", "told", "according", "meet", "met", "by", "and", "with", "from", "also", "today", "then", "while"]);
      const toks = m[1].split(/\s+/);
      while (toks.length > 2 && lead.has(toks[0].toLowerCase())) toks.shift();
      const name = personName(toks.join(" "));
      if (name && namesCompany(m[3], companyName) && !out.some((o) => samePersonName(o.name, name))) out.push({ name, title: /co-?\s?founder/i.test(m[2]) ? "Co-founder" : "Founder", quote: s.slice(0, 240) });
    }
  }
  return out;
}

/**
 * Keeps the founders some source grounds (sentenceGroundsFounder, or the
 * strict foundersFromText "<Company> was founded by ..." pattern); drops
 * anyone named among the round's investors, and anyone no source grounds.
 */
export function groundFounders<T extends { name: string }>(
  founders: T[],
  sources: FounderSource[],
  companyName: string,
  investorNames: string[],
): { kept: Array<T & { grounded_url?: string; grounded_quote?: string }>; dropped: Array<{ name: string; reason: FounderDropReason }> } {
  const kept: Array<T & { grounded_url?: string; grounded_quote?: string }> = [];
  const dropped: Array<{ name: string; reason: FounderDropReason }> = [];
  for (const f of founders) {
    if (!f?.name) continue;
    if (investorNames.some((n) => n && samePersonName(n, f.name))) { dropped.push({ name: f.name, reason: "founder_is_investor" }); continue; }
    // The source that grounds the founder is kept with it (owner, 2026-11-02: every value with its source), and the words that ground him as his quote (round 10).
    let found: { url: string; quote: string } | null = null;
    for (const src of sources) {
      if (src.source_type === "company_site" && isThirdPartyPage(src.url)) continue;   // a customer / project / case-study page (subject.ts)
      // Another company's LinkedIn page ("linkedin.com/company/ceragem" for Ybrain) never grounds one.
      const li = src.url.match(/linkedin\.com\/company\/([^/?#]+)/i)?.[1]?.toLowerCase().replace(/[^a-z0-9]/g, "");
      const ownSlug = companyName.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (li && ownSlug.length >= 3 && !li.includes(ownSlug) && !ownSlug.includes(li)) continue;
      const text = `${src.title ?? ""}\n${src.content}`;
      const own = src.source_type === "company_site";
      const byText = foundersFromText(text, companyName, { url: src.url, title: src.title }).find((x) => samePersonName(x.name, f.name));
      if (byText) { found = { url: src.url, quote: sentencesOf(text).find((x) => /found/i.test(x) && nameIndex(f.name, x) >= 0)?.slice(0, 240) ?? byText.name }; break; }
      const sentence = sentencesOf(text).find((x) => sentenceGroundsFounder(x, f.name, companyName, own));
      if (sentence) { found = { url: src.url, quote: sentence.slice(0, 240) }; break; }
      // A team or about page of the company's own site: the full name with the title Founder / Co-founder (any language), or "<Name>, founder of <this company>" in an article.
      const card = (own ? foundersFromCards(text, companyName) : []).find((x) => samePersonName(x.name, f.name)) ?? foundersFromMentions(text, companyName).find((x) => samePersonName(x.name, f.name));
      if (card) { found = { url: src.url, quote: card.quote }; break; }
    }
    if (found) kept.push({ ...f, grounded_url: found.url, grounded_quote: found.quote });
    else dropped.push({ name: f.name, reason: "founder_not_grounded" });
  }
  return { kept, dropped };
}

/** "Prof. Matt Niessner" → "Matt Niessner", "Dr. Elad Walach" → "Elad Walach" (owner, 2026-11-01: a founder's name, no title). */
export function stripHonorific(name: string): string {
  // "Kiwon Lee 님" (Ybrain, model check 2026-11-02): Korean / Japanese honorific suffixes too.
  return name.replace(/^\s*((prof|professor|dr|doctor|mr|mrs|ms|sir|dame)\.?\s+)+/i, "").replace(/\s*(님|씨|さん|様|先生|氏)\s*$/u, "").trim();
}

const BIO_STOPWORDS = new Set(["about", "after", "also", "among", "before", "being", "company", "where", "which", "while", "their", "there", "these", "those", "under", "since", "through", "within", "years", "other", "into", "from", "with", "that", "this", "have", "were", "will", "been", "more", "most", "such", "they", "them", "then", "than", "when", "what", "over", "both", "each", "only", "very", "well", "previously", "currently", "serves", "served", "including"]);
const stem = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, 5);

/**
 * A bio keeps only the sentences its sources support (owner, 2026-11-02 — field review run 1:
 * Raycho Raychev's bio said "described as founded by a veteran", which no source says). A
 * sentence stays when every number and every capitalised name in it appears in the sources,
 * and at least two thirds of its other content words do (by stem). Null when nothing stays.
 */
const ROLES: Array<[RegExp, RegExp]> = [
  [/\b(vp|vice[- ]president)\b/i, /\b(vp|vice[- ]president)\b/i],
  [/\bceo\b|chief executive|directeur g[ée]n[ée]ral|\bpdg\b/i, /\bceo\b|chief executive|directeur g[ée]n[ée]ral|\bpdg\b/i],
  [/\bcto\b|chief technology|chief technical/i, /\bcto\b|chief technolog|chief technical/i],
  [/\bcoo\b|chief operating/i, /\bcoo\b|chief operating/i],
  [/\bcfo\b|chief financial/i, /\bcfo\b|chief financial/i],
  [/\bcmo\b|chief marketing/i, /\bcmo\b|chief marketing/i],
  [/\bcpo\b|chief product/i, /\bcpo\b|chief product/i],
  [/\bcro\b|chief revenue/i, /\bcro\b|chief revenue/i],
  [/founder|\bfounded\b/i, /founder|\bfounded\b/i],
  [/\bchair(man|woman|person)?\b/i, /\bchair/i],
];

/**
 * Every role a title or sentence gives a person (CEO, CTO, founder, VP…) is written beside
 * their name in one of the sources (field review runs 1–2: "Co-Founder & CEO, Unacademy Test
 * Prep", NPCx's CEO as "CTO", CData's CEO as "founder"). Beside: from 80 characters before
 * the name to 150 after it. A title without a known role passes.
 */
const ROLE_LABELS = ["VP", "CEO", "CTO", "COO", "CFO", "CMO", "CPO", "CRO", "Founder", "Chair"];

/** The roles of the title (indices into ROLES) and the ones some mention of the person, beside the name, carries. */
function rolesBesideName(personName: string, roleText: string, sourceTexts: string[], otherPeople: string[]): { wanted: number[]; satisfied: Set<number> } {
  const wantedIdx = ROLES.map(([inTitle], i) => (inTitle.test(roleText) ? i : -1)).filter((i) => i >= 0);
  const satisfied = new Set<number>();
  if (!wantedIdx.length) return { wanted: [], satisfied };
  const tokens = fold(personName).toLowerCase().split(/[^a-z]+/).filter((t) => t.length > 1);
  if (tokens.length < 2) return { wanted: wantedIdx, satisfied };
  const re = new RegExp(`\\b${tokens[0]}\\b[^a-z]+(?:[a-z.]+[^a-z]+){0,2}${tokens[tokens.length - 1]}\\b`, "g");
  // After the first mention an article says "Shetty", not "Nischal Shetty" (review 9: Crowdfire's CEO): the surname alone counts
  // in a source that names the person in full.
  const reLast = new RegExp(`\\b${tokens[tokens.length - 1]}\\b`, "g");
  const own = new Set(tokens);
  const others = [...new Set(otherPeople.flatMap((n) => fold(n).toLowerCase().split(/[^a-z]+/).filter((t) => t.length > 2 && !own.has(t))))];
  const scan = (text: string, rx: RegExp) => {
    for (const m of text.matchAll(rx)) {
      const at = m.index ?? 0;
      let before = text.slice(Math.max(0, at - 80), at);
      let after = text.slice(at + m[0].length, at + m[0].length + 150);
      // Another person's name ends the window: on a team page the next card's title is theirs.
      for (const t of others) {
        const wre = new RegExp(`\\b${t}\\b`);
        const a = after.search(wre);
        if (a >= 0) after = after.slice(0, a);
        const b = [...before.matchAll(new RegExp(`\\b${t}\\b`, "g"))].pop();
        if (b?.index !== undefined) before = before.slice(b.index + t.length);
      }
      const window = before + m[0] + after;
      for (const i of wantedIdx) if (ROLES[i][1].test(window)) satisfied.add(i);
    }
  };
  for (const raw of sourceTexts) {
    const text = fold(raw).toLowerCase();
    scan(text, re);
    if (tokens[tokens.length - 1].length >= 4 && new RegExp(re.source).test(text)) scan(text, reLast);
  }
  return { wanted: wantedIdx, satisfied };
}

/**
 * Every role a title or sentence gives a person (CEO, CTO, founder, VP…) is written beside
 * their name in one of the sources (field review runs 1–2: "Co-Founder & CEO, Unacademy Test
 * Prep", NPCx's CEO as "CTO", CData's CEO as "founder"). Beside: from 80 characters before
 * the name to 150 after it. Each role needs a mention that carries it; the roles need not share one mention
 * (run 11). A title without a known role passes.
 */
export function roleSupported(personName: string, roleText: string, sourceTexts: string[], otherPeople: string[] = []): boolean {
  const { wanted, satisfied } = rolesBesideName(personName, roleText, sourceTexts, otherPeople);
  if (!wanted.length) return true;
  if (fold(personName).toLowerCase().split(/[^a-z]+/).filter((t) => t.length > 1).length < 2) return false;
  return wanted.every((i) => satisfied.has(i));
}

/**
 * The roles of a title that the sources do carry beside the name, as a title ("Founder"), or null when none. For a leader whose full title is
 * not all verified: the verified part is written instead of dropping the person (owner's rule: missing is better than wrong; run 11, Scripbox:
 * "Founded in 2012 by Atul Shinghal" gives Founder, no source gives CEO).
 */
export function supportedRoleSubset(personName: string, roleText: string, sourceTexts: string[], otherPeople: string[] = []): string | null {
  const { wanted, satisfied } = rolesBesideName(personName, roleText, sourceTexts, otherPeople);
  const ok = wanted.filter((i) => satisfied.has(i));
  return ok.length && ok.length < wanted.length ? ok.map((i) => ROLE_LABELS[i]).join(" & ") : null;
}

/**
 * The person's card on a page, by the HTML's structure (owner, 2026-11-03): from the element
 * that holds the name, up to the element that is one of a row of alike siblings (the cards of
 * a team grid) — never one holding another known person's name, never more than 500
 * characters. The text of each card found; empty when the name is not on the page.
 */
export function personCardsInHtml(html: string, personName: string, otherPeople: string[] = [], opts: { keepCase?: boolean; maxLen?: number } = {}): string[] {
  const maxLen = opts.maxLen ?? 500;
  const $ = cheerio.load(html);
  $("script, style, noscript, svg, head").remove();
  // Elements are separate words ("<h3>Liron Bitan</h3><p>VP R&D</p>" is not "Bitanvp").
  $("body *").each((_, el) => { $(el).prepend(" ").append(" "); });
  const norm = (t: string) => fold(t).toLowerCase().replace(/\s+/g, " ").trim();
  const tokens = norm(personName).split(/[^a-z]+/).filter((t) => t.length > 1);
  if (tokens.length < 2) return [];
  const nameRe = new RegExp(`\\b${tokens[0]}\\b[^a-z]+(?:[a-z.]+[^a-z]+){0,2}${tokens[tokens.length - 1]}\\b`);
  const otherRes = otherPeople.map((n) => norm(n).split(/[^a-z]+/).filter((t) => t.length > 1))
    .filter((t) => t.length >= 2 && !(t[0] === tokens[0] && t[t.length - 1] === tokens[tokens.length - 1]))
    .map((t) => new RegExp(`\\b${t[0]}\\b[^a-z]+(?:[a-z.]+[^a-z]+){0,2}${t[t.length - 1]}\\b`));
  const textOf = (el: cheerio.Cheerio<any>) => norm(el.text());
  const cards: string[] = [];
  // The innermost elements whose text holds the name.
  const holders = $("body *").filter((_, el) => nameRe.test(textOf($(el))) && !$(el).children().toArray().some((c) => nameRe.test(textOf($(c)))));
  holders.each((_, el) => {
    let node = $(el);
    for (let depth = 0; depth < 8; depth++) {
      const parent = node.parent();
      if (!parent.length || parent.is("body, html")) break;
      const tag = (node.prop("tagName") ?? "").toString();
      const cls = node.attr("class") ?? "";
      const alike = node.siblings().toArray().filter((sib) => (($(sib).prop("tagName") ?? "").toString() === tag) && ($(sib).attr("class") ?? "") === cls);
      // One card of a row of alike cards, and more than the name alone.
      if (alike.length > 0 && textOf(node).length > norm(personName).length + 2) break;
      const pText = textOf(parent);
      if (pText.length > maxLen || otherRes.some((r) => r.test(pText))) break;
      node = parent;
    }
    const t = opts.keepCase ? node.text().replace(/\s+/g, " ").trim() : textOf(node);
    if (textOf(node).length <= maxLen && !cards.includes(t)) cards.push(t);
  });
  return cards;
}

const PERSON_PRONOUN = /\b(he|she|his|her|him|they|their|them)\b/i;

export function supportedBio(bio: string, sourceTexts: string[], personName: string, otherPeople: string[] = []): string | null {
  const text = sourceTexts.join(" \n ");
  const hay = text.toLowerCase();
  const stems = new Set((text.match(/[\p{L}\p{N}]{4,}/gu) ?? []).map(stem));
  const own = new Set(personName.toLowerCase().split(/\s+/));
  const nameParts = personName.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  const kept = bio.split(/(?<=[.!?])\s+/).filter((sentence) => {
    // About the person (field review run 2: "Databand was acquired by IBM in July 2022.").
    const lower = sentence.toLowerCase();
    if (!nameParts.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lower)) && !PERSON_PRONOUN.test(sentence)) return false;
    // Its roles beside the person's name in a source.
    if (!roleSupported(personName, sentence, sourceTexts, otherPeople)) return false;
    const words: string[] = [...(sentence.match(/[\p{L}\p{N}][\p{L}\p{N}'&.-]*/gu) ?? [])];
    const numbers = words.filter((w) => /^\d{2,}/.test(w));
    if (numbers.some((n) => !hay.includes(n.replace(/[.,]$/, "")))) return false;
    const names = words.slice(1).filter((w) => /^\p{Lu}/u.test(w) && !own.has(w.toLowerCase()) && w.length > 2);
    if (names.some((n) => !hay.includes(n.toLowerCase().replace(/[.,']+$/, "")))) return false;
    const content = words.filter((w) => w.length >= 5 && !/^\p{Lu}/u.test(w) && !/^\d/.test(w) && !BIO_STOPWORDS.has(w.toLowerCase()));
    if (!content.length) return true;
    const missing = content.filter((w) => !stems.has(stem(w))).length;
    return missing / content.length <= 1 / 3;
  });
  return kept.length ? kept.join(" ") : null;
}

/**
 * A person's role at THIS company (owner, 2026-11-04 — field review run 4, InfiniGrow's
 * "Board & Advisor; Founder & CMO, StreamElements"):
 *   - an advisor (advisor, advisory board) is not kept at all;
 *   - a board member is kept apart, as "Chairman" or "Board member" — never with a role at
 *     another company;
 *   - any other role keeps only its parts that are not a role at another company: "Founder,
 *     Sisense" never makes anyone a founder here. Nothing left: null.
 */
export function roleAtCompany(role: string | null | undefined, companyName: string): { kind: "advisor" | "board" | "leader"; role: string | null } {
  const raw = (role ?? "").trim();
  const ownName = fold(companyName).toLowerCase().replace(/\b(inc|ltd|llc|corp|gmbh|ag|bv)\b\.?/g, " ").trim();
  // Parts: "A; B", "A | B", "A · B".
  const parts = raw.split(/\s*(?:;|\||·)\s*/).filter(Boolean);
  const elsewhere = (part: string) => {
    const m = part.match(/(?:,|\bat\b|\bof\b|@)\s*([A-Z][\w.&' -]{1,40})$/);
    if (!m) return false;
    const org = fold(m[1]).toLowerCase().trim();
    if (/^(the )?(board|company|directors|advisors|advisory board)$/.test(org)) return false;
    // A second role after the comma is not an organisation ("Co-Founder, Chief Executive Officer", "Co-founder, CTO": owner, batch 7 — Inipharm, Snupit, UltraVox).
    if (/\b(ceo|cto|coo|cfo|cmo|cpo|cro|ciso|chief|officer|founder|co-?founder|president|vice|vp|svp|evp|head|director|manager|executive|chair\w*|partner|lead|principal|owner|managing)\b/i.test(org)) return false;
    return !(org.includes(ownName) || ownName.includes(org));
  };
  const own = parts.filter((p) => !elsewhere(p));
  const text = own.join("; ");
  if (/\badvis(?:or|er|ory)\b/i.test(text) || (!own.length && /\badvis(?:or|er|ory)\b/i.test(raw))) return { kind: "advisor", role: null };
  const executive = /\b(ceo|cto|coo|cfo|cmo|cpo|cro|chief|founder|co-?founder|president|vp|vice president|head|director of|general manager|managing director)\b/i.test(text);
  if (!executive && /\b(chair(?:man|woman|person)?|board)\b/i.test(text)) {
    return { kind: "board", role: /\bchair/i.test(text) ? "Chairman" : "Board member" };
  }
  return { kind: "leader", role: own.length ? text : null };
}


const CREDENTIALS = "phd|ph\\.d|md|m\\.d|mba|rd|cpa|esq|ms|msc|bsc|ma|jd|dds|dvm|pe|dr";
const TITLE_WORD = /\b(ceo|cto|coo|cfo|cmo|cpo|cro|ciso|chief|founder|co-?founder|president|vp|svp|evp|vice president|head|director|manager|lead|officer|partner|general manager|managing director)\b/i;
const ACRONYMS = new Set(["ceo", "cto", "coo", "cfo", "cmo", "cpo", "cro", "ciso", "vp", "svp", "evp", "gm", "us", "uk", "r&d", "ai", "hr", "it"]);

/**
 * The title a person's card gives when the extraction gave none (owner, 2026-11-06 — Quris AI's team page:
 * "Shelly Maman, PhD  Head of Strategic Alliances"): what follows the name and its credentials, up to the
 * first sentence stop, when it reads as a role. null when the card holds no such phrase. The card is the
 * lower-cased text personCardsInHtml returns.
 */
export function titleFromCard(personName: string, card: string): string | null {
  const tokens = fold(personName).toLowerCase().split(/[^a-z]+/).filter((t) => t.length > 1);
  if (tokens.length < 2) return null;
  const text = fold(card).toLowerCase().replace(/\s+/g, " ").trim();
  const nameEnd = new RegExp(`\\b${tokens[0]}\\b[^a-z]+(?:[a-z.]+[^a-z]+){0,2}${tokens[tokens.length - 1]}\\b`).exec(text);
  if (!nameEnd) return null;
  let rest = text.slice(nameEnd.index + nameEnd[0].length).replace(new RegExp(`^(?:[\\s,.]*\\b(?:${CREDENTIALS})\\b)+`, "i"), "").replace(/^[\s,.:;|·•–—-]+/, "");
  rest = rest.split(/[.;|·•\n]|\s{2,}| [-–—] /)[0].trim();
  const words = rest.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 9 || !TITLE_WORD.test(rest)) return null;
  return words.map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : /^(of|and|the|for|in|at|&)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1))).join(" ").replace(/\bR&d\b/g, "R&D");
}


const CARD_NOISE = /\b(?:read (?:more|less)|show (?:more|less)|view (?:full )?(?:bio|profile)|learn more|see (?:more|bio)|linkedin|twitter|x\.com|follow|connect|close)\b|[×✕✖]/gi;
const BIO_CUE = /\b(?:experience|previously|prior to|before (?:joining|founding|that)|founded|co-?founded|served|led|leads|joined|worked|holds|degree|graduat\w+|ph\.?d|mba|studied|university|college|years|career|expertise|background|veteran|managed|built|launched|headed|oversees|responsible|began|started|earned)\b/i;
/**
 * What makes text a person's BACKGROUND (owner, 2026-11-12, run 10): past roles, experience, education, military service. A description of the
 * current role, or a quote of the person ("We're not selling a technology"), is not one (Swimm's Oren Toledano).
 */
export const BIO_BACKGROUND = /\b(?:previously|prior to|formerly|before (?:joining|founding|that|this)|ex-|alum(?:nus|ni|na)?|graduat\w+|ph\.?d|mba|m\.?d\.?|degree|studied|alma mater|\d+\+?\s+years|years of experience|decades?|career|veteran|served|worked (?:at|for|as|with|on)|held (?:roles|positions|senior)|spent|(?:began|started) (?:his|her|their) career|earned|turned|background|experience (?:in|at|as|with)|(?:was|were) (?:a|an|part of|the|among)|unit \d+|idf|special forces)\b/i;
const PRONOUN = /\b(?:he|she|they|his|her|their)\b/i;
const TITLES = /\b(?:ceo|cto|coo|cfo|cmo|cpo|cro|ciso|chief [a-z]+ officer|founder|co-?founder|president|vp|svp|evp|vice president|head of|general manager|managing director)\b/gi;
/**
 * The biography a team page's card carries, word for word (owner, 2026-11-10): the card's text, with only its header (the person's
 * name and title at the start) and the page's buttons taken off. The name stays wherever the text uses it. null unless what is left
 * is about this person: it names or points to them (name, he/she), reads as a biography (roles, experience, education), is not a
 * menu of several people, does not name another person of the company, and is not the company's marketing.
 */
export function bioFromCard(card: string, personName: string, title?: string | null, otherPeople: string[] = []): string | null {
  const original = card.replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();
  const parts = fold(personName).split(/[^A-Za-z]+/).filter((x) => x.length > 1);
  if (parts.length < 2) return null;
  const first = parts[0], last = parts[parts.length - 1];
  const nameAnywhere = new RegExp(`${first}[^A-Za-z]+(?:[A-Za-z.]+[^A-Za-z]+){0,2}${last}`, "i");
  if (!nameAnywhere.test(fold(original))) return null;
  // Only a header at the start is removed: honorific, name, credentials, then the title.
  let t = original.replace(CARD_NOISE, " ").replace(/\s+/g, " ").trim();
  const header = new RegExp(`^(?:(?:dr|prof|professor|mr|mrs|ms)\\.?\\s+)?${first}[^A-Za-z]+(?:[A-Za-z.]+[^A-Za-z]+){0,2}${last}(?:\\s*,?\\s*(?:${CREDENTIALS}))*[\\s,.:;|·•–—-]*`, "i");
  t = t.replace(header, "");
  if (title) t = t.replace(new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}[\\s,.:;|·•–—-]*`, "i"), "");
  t = t.replace(/^[\s,.:;|·•–—-]+/, "").trim();
  // The name was the subject of the first sentence ("Krish Subramanian, CEO & Co-founder at Chargebee, leverages …"): keep it.
  if (/^[a-z]/.test(t)) {
    const at = fold(original.replace(CARD_NOISE, " ")).search(nameAnywhere);
    t = original.replace(CARD_NOISE, " ").replace(/\s+/g, " ").trim().slice(Math.max(0, at)).trim();
    // A heading with the name, then a paragraph that begins with it: the name once.
    t = t.replace(/^([\p{L}.' -]{5,60}?)\s+\1(?=[,\s])/u, "$1");
  }
  const words = t.split(/\s+/).filter(Boolean);
  const sentences = t.split(/(?<=[.!?])\s+/).filter((x) => x.split(/\s+/).length >= 6);
  if (t.length < 90 || words.length < 14 || !sentences.length) return null;
  // About this person: the name in the text, or he / she / they.
  const lastOnly = new RegExp(`\\b${last}\\b`, "i");
  if (!lastOnly.test(fold(t)) && !new RegExp(`\\b${first}\\b`, "i").test(fold(t)) && !PRONOUN.test(t)) return null;
  if (!BIO_CUE.test(t)) return null;
  if (!BIO_BACKGROUND.test(t)) return null;   // only the current role, or a quote of the person: not a background
  // A menu or a row of people (Tevel's "Our Team Our Team … Chief Financial Officer … Chief Operations Officer …").
  if (/\b(\w+ \w+)\s+\1\b/i.test(t.slice(0, 80)) && /\bour team\b/i.test(t)) return null;
  if ((t.match(TITLES) ?? []).length > 3) return null;
  // Another person of the company in the text: a shared paragraph (ConductorOne's "Alex Bovee and Paul Querna met …").
  for (const o of otherPeople) {
    const ol = fold(o).split(/[^A-Za-z]+/).filter((x) => x.length > 2).pop();
    if (ol && ol.toLowerCase() !== last.toLowerCase() && new RegExp(`\\b${ol}\\b`, "i").test(fold(t))) return null;
  }
  if (t.length <= 900) return t;
  const cut = t.slice(0, 900);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > 200 ? cut.slice(0, end + 1) : null;
}


/** One entry per person: the same name twice (a card and a text mention, "Rafał Chojecki" and "Rafal Chojecki") becomes one, with the titles joined (owner, round 10: Motorway, Versabox). */
export function mergeLeadersByPerson<T extends { name: string; role?: string | null }>(people: T[]): T[] {
  const key = (n: string) => n.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ł/g, "l").replace(/ø/g, "o").replace(/đ/g, "d").replace(/ß/g, "ss").replace(/\b(dr|mr|mrs|ms|prof)\.?\s/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const out: T[] = [];
  for (const p of people) {
    const same = out.find((q) => key(q.name) === key(p.name));
    if (!same) { out.push({ ...p }); continue; }
    const have = (same.role ?? "").toLowerCase();
    const add = (p.role ?? "").trim();
    if (add && !have.includes(add.toLowerCase())) same.role = same.role ? `${same.role} · ${add}` : add;
    for (const k of Object.keys(p) as Array<keyof T>) if (same[k] == null || same[k] === "") same[k] = p[k];
  }
  return out;
}

/** One founder per person (owner, round 10: "Alastair Mills — Founder" and "— Founder and CEO" are one row): the title that contains the others, else the longest; the first one's source and quote stay. */
export function mergeFoundersByName<T extends { name: string; title?: string | null }>(founders: T[]): T[] {
  const key = (n: string) => n.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ł/g, "l").replace(/ø/g, "o").replace(/đ/g, "d").replace(/ß/g, "ss").replace(/\b(dr|mr|mrs|ms|prof)\.?\s/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const out: T[] = [];
  for (const f of founders) {
    const same = out.find((q) => key(q.name) === key(f.name));
    if (!same) { out.push({ ...f }); continue; }
    const a = (same.title ?? "").trim(), b = (f.title ?? "").trim();
    if (b && (!a || (b.toLowerCase().includes(a.toLowerCase()) && b.length > a.length) || (!a.toLowerCase().includes(b.toLowerCase()) && b.length > a.length))) same.title = b;
    for (const k of Object.keys(f) as Array<keyof T>) if (same[k] == null || same[k] === "") same[k] = f[k];
  }
  return out;
}


const FOUNDER_PART = /^(?:co-?\s?)?founders?$/i;
/** A role part as a pattern: "CEO" also reads "Chief Executive Officer", "Chief Product Officer" also "CPO". */
export function roleRegex(part: string): RegExp {
  const t = part.trim().toLowerCase();
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const alts = [esc(t)];
  if (t === "ceo") alts.push("chief executive(?: officer)?", "managing director");
  const chief = t.match(/^chief (\w+)(?: \w+)? officer$/);
  if (chief) alts.push(`c${chief[1][0]}o`);
  if (/^c[a-z]o$/.test(t)) alts.push(`chief ${t[1] === "e" ? "executive" : t[1] === "p" ? "product" : t[1] === "t" ? "technology" : t[1] === "f" ? "financial" : t[1] === "o" ? "operating" : t[1] === "m" ? "marketing" : t[1] === "r" ? "revenue" : "\\w+"} officer`);
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join("|")})(?![\\p{L}\\p{N}])`, "iu");
}

/**
 * The sentence (or line) of a source that names the person AND the executive role (owner, round 10, batch 6: Sherlok's "founder Adam Grocke explains…" is no proof that he is its CEO):
 * every executive part of the role ("Founder & CEO" → "CEO"; "Founder" alone is the founders' field) must be in it. Null when no source says it.
 */
export function leaderRoleEvidence(name: string, role: string, sources: Array<{ url: string; title?: string | null; content?: string | null }>): { url: string; quote: string } | null {
  const parts = role.split(/\s*(?:&|,|\/|·|\band\b)\s*/i).map((x) => x.trim()).filter((x) => x && !FOUNDER_PART.test(x));
  if (!parts.length) return null;
  const res = parts.map(roleRegex);
  const last = fold(name.trim().split(/\s+/).pop() ?? name).toLowerCase();
  for (const src of sources) {
    const text = `${src.title ?? ""}\n${src.content ?? ""}`;
    for (const piece of text.split(/(?<=[.!?])\s+|\n+/)) {
      const t = piece.trim();
      if (t.length < 8 || t.length > 320) continue;
      if (!fold(t).toLowerCase().includes(last)) continue;
      if (res.every((re) => re.test(t))) return { url: src.url, quote: t };
    }
  }
  return null;
}

/**
 * LinkedIn links filed inside the founders' entries (owner, 2026-11-24), only for a founder this run verified (owner, 2026-11-27: Badi's Pablo, a founder on file that no source of the run names, got a link). A founder
 * that has a link already keeps it. Returns the new list and the links that were attached.
 */
export function attachFounderLinks<F extends { name?: string; linkedin_url?: string | null }, L extends { name: string; kind: string; url: string }>(
  founders: F[], links: L[], verifiedNames: string[],
): { founders: F[]; attached: Array<{ founder: F; link: L }> } {
  const attached: Array<{ founder: F; link: L }> = [];
  const next = founders.map((f) => {
    const l = links.find((x) => x.kind === "founder" && f?.name && samePersonName(x.name, f.name));
    if (!l || f.linkedin_url || !verifiedNames.some((n) => samePersonName(n, f.name!))) return f;
    attached.push({ founder: f, link: l });
    return { ...f, linkedin_url: l.url };
  });
  return { founders: next, attached };
}

/**
 * An entry on file named "<UNKNOWN>" (a placeholder an old run wrote: Heron Data, P-Cure, Lukka) is kept by the write unless the owner has asked to remove it (REMOVE_UNKNOWN_FOUNDERS=1) — and then only when it has no
 * other field with a value; each removal is reported. `cleaned` is the merged list after cleanPeople; the placeholders it dropped are put back at the end of it, as they were on file.
 */
export function keepPlaceholderEntries<T extends { name?: string | null }>(onFile: T[], cleaned: T[], remove: boolean, log: (message: string) => void = () => {}): T[] {
  const placeholder = (e: T) => /^<\s*unknown\s*>$/i.test((e?.name ?? "").trim());
  const out = [...cleaned];
  for (const e of onFile.filter(placeholder)) {
    if (out.some((x) => placeholder(x))) continue;
    const others = Object.entries(e as Record<string, unknown>).filter(([k, v]) => k !== "name" && v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0));
    if (remove && others.length === 0) { log(`removed the placeholder "${e.name}" (no other field on it)`); continue; }
    out.push(e);
    if (remove) log(`kept the placeholder "${e.name}": it has other fields (${others.map(([k]) => k).join(", ")})`);
  }
  return out;
}
