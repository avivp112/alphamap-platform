/**
 * lib/funds/firmExtract.ts — one extraction call for a fund (firm level, stage 2), v2's pattern: pure build / process functions (tested offline) and a thin API wrapper.
 * Every value cites a source id (W1…) and a verbatim quote; code verifies the quote against the page (translated first when the page is not English) and the value against the quote.
 * Rules enforced here: no value without a quote · the firm is the sentence's subject (own site: the structure of the site is enough) · HQ needs city AND country in the quote, or an explicit
 * "headquartered in / based in" · AUM as written, with the source's date, never today's · partners: full names only, titles as written, only Partner / General / Managing / Founding counted
 * (partners.ts) · a portfolio page is active / exited only when the site separates them, otherwise "listed in portfolio".
 */
import type Anthropic from "@anthropic-ai/sdk";
import { requestFor } from "../enrichment/models.ts";
import { sanitizeModelOutput, ensureArray } from "../enrichment/sanitize.ts";
import { verifyEvidence, quoteMatchesSource, normalizeForMatch, dateInSentence, type EvidenceSource } from "../enrichment/evidence.ts";
import { formatSourcesForPrompt, type LabeledSource } from "../enrichment/sources.ts";
import { sentenceNamesCompany } from "../enrichment/subject.ts";
import { quotePair } from "../enrichment/translate.ts";
import { kindOfPath } from "./firmPages.ts";
import { stagesFromQuote, stageBandFromQuote, unknownRangeStart } from "./stages.ts";
import { checkSizeFromQuote, geographiesFromQuote } from "./quoteFacts.ts";
import { normCountry } from "./country.ts";
import { partnerClass, seniorityOf, isFullName, isGroupLabel, type RoleClass, type Seniority } from "./partners.ts";

export const INVESTOR_TYPES = ["vc", "cvc", "micro_vc", "accelerator", "pe", "growth", "family_office", "other"] as const;
export const STAGES = ["Pre-Seed", "Seed", "Series A", "Series B", "Series C+", "Growth"] as const;
const STAGE_WORDS: Record<string, RegExp> = { "Pre-Seed": /pre[- ]?seed/i, Seed: /\bseed\b/i, "Series A": /series a\b|\bA round\b/i, "Series B": /series b\b/i, "Series C+": /series [c-z]\b|late[- ]stage/i, Growth: /\bgrowth\b|expansion/i };
const TYPE_WORDS: Record<string, RegExp> = { vc: /venture|vc\b/i, cvc: /corporate|strategic|venture arm|parent/i, micro_vc: /micro|pre[- ]?seed|\bseed\b/i, accelerator: /accelerator|incubator|studio|program/i, pe: /private equity|buyout|growth equity|\bpe\b/i, growth: /growth (equity|investor|investment|fund|capital|stage)|series a through|pre[- ]?ipo/i, family_office: /family office/i, other: /./ };
export const HQ_EXPLICIT = /\b(headquartered|head ?office|main office|headquarters|hq)\b|\b[\p{L}.\- ]{2,30}-based\b|\bbased in\b/iu;
/** The year is a PREDECESSOR's ("We began our journey in 2006 as Sequoia Capital India"): earlier roots, so origin_year, not the year the firm began under its current name. */
export const PREDECESSOR = /\bin\s+\d{4}\s+as\b|\b(formerly|previously (?:known|called|named)|rebrand\w*|renamed|spun? ?out|spin-?out|originally|started as|began as)\b/i;
const FOUNDING_WORDS = /\b(found|establish|since|est\.?|launched|inception|incorporated|began|started|formed|born|set up)/i;

export interface Accepted { field: string; value: string; source_id: string; source_url: string; source_type: string; quote: string; quote_original: string; quote_translated: string | null; extra?: Record<string, string> }
export interface Dropped { field: string; value: string; reason: string; quote?: string }
export interface PartnerOut { full_name: string; title: string; role_class: RoleClass; seniority: Seniority; counted: boolean; background: string; source_id: string; source_url: string; quote: string }
export interface PortfolioOut { company_name: string; section: string; status: "listed_in_portfolio" | "active" | "exited"; source_id: string; source_url: string }
export interface FirmExtraction { accepted: Accepted[]; dropped: Dropped[]; partners: PartnerOut[]; portfolio: PortfolioOut[]; flags: string[] }
export interface FirmInput { name: string; website: string; given_type?: string }

const claim = (value: Record<string, unknown>) => ({ type: "object", properties: { value, source_id: { type: "string" }, evidence_quote: { type: "string" } }, required: ["value", "source_id", "evidence_quote"] });

export function firmExtractionTool(fields?: string[]) {
  const tool = {
    name: "save_firm_extraction",
    description: "Save what the firm's own pages state about the firm. Omit a field that no source states. Never infer.",
    input_schema: {
      type: "object",
      properties: {
        investor_type: claim({ type: "string", enum: [...INVESTOR_TYPES] }),
        thesis_points: { type: "array", description: "The firm's INVESTMENT THESIS as its pages state it: what it believes, who and what it looks for, where it adds value, how it differs. One point per distinct idea, at most 4. `point` is YOUR neutral restatement in the third person (no 'we', at most 25 words), stated directly (\"Backs founders before consensus forms\", never \"The firm states that…\"), and may contain ONLY what its evidence_quote says; the quote must be about THIS firm, never about a portfolio company; evidence_quote is copied word for word. Skip a slogan that says nothing about how or what the firm invests.", items: { type: "object", properties: { point: { type: "string" }, source_id: { type: "string" }, evidence_quote: { type: "string" } }, required: ["point", "source_id", "evidence_quote"] } },
        offices: { type: "array", description: "EVERY office address the pages show (contact, about, footer), one entry per office, even if the page shows several. Do not choose one as the headquarters.", items: { type: "object", properties: { city: { type: "string" }, country: { type: "string" }, address: { type: "string", description: "As written on the page." }, source_id: { type: "string" }, evidence_quote: { type: "string", description: "The line of the page with the address." } }, required: ["city", "country", "source_id", "evidence_quote"] } },
        headquarters: { type: "object", description: "ONLY when a page says in words that this is the firm's headquarters / head office / that the firm is headquartered or based there. An address alone is an office, not the headquarters.", properties: { city: { type: "string" }, country: { type: "string" }, source_id: { type: "string" }, evidence_quote: { type: "string" } }, required: ["city", "country", "source_id", "evidence_quote"] },
        founded_year: claim({ type: "integer", description: "The year the firm began operating as an independent venture firm under its CURRENT name, as the page says it. Leave it out when the page does not say. Earlier roots (a family office, a predecessor) are NOT this year." }),
        origin_year: claim({ type: "integer", description: "The year of EARLIER roots the page states (e.g. a family-office history that came before the firm); leave out when none." }),
        stages: claim({ type: "array", items: { type: "string", enum: [...STAGES] } }),
        sectors: claim({ type: "array", items: { type: "string" }, description: "EVERY item of an enumeration in the quote, one per entry (\"healthcare and financial services\" is two entries; \"A, B and C\" is three)." }),
        geographies: claim({ type: "array", items: { type: "string" }, description: "EVERY place of an enumeration in the quote about where the firm invests, one per entry." }),
        check_size: claim({ type: "string", description: "As written, e.g. \"$500K–$3M\"." }),
        aum: { type: "object", properties: { value: { type: "string", description: "As written, e.g. \"over $1B\"." }, as_of: { type: "string", description: "The date the SOURCE gives for it (YYYY or YYYY-MM-DD), or empty." }, source_id: { type: "string" }, evidence_quote: { type: "string" } }, required: ["value", "source_id", "evidence_quote"] },
        accepts_pitches: { type: "object", properties: { pitch_url: { type: "string", description: "The address of a pitch form or the general email the firm publishes." }, source_id: { type: "string" }, evidence_quote: { type: "string" } }, required: ["pitch_url", "source_id", "evidence_quote"] },
        partners: { type: "array", description: "Everyone the team page lists, title exactly as written.", items: { type: "object", properties: { full_name: { type: "string" }, title: { type: "string" }, background: { type: "string", description: "Only what the page says, e.g. \"former founder of X\"." }, source_id: { type: "string" }, evidence_quote: { type: "string", description: "The line of the page with the name and the title." } }, required: ["full_name", "title", "source_id", "evidence_quote"] } },
        portfolio: { type: "array", description: "Every company the portfolio page shows (also logos: use the alt text, file name or link).", items: { type: "object", properties: { company_name: { type: "string" }, section: { type: "string", enum: ["portfolio", "current", "exits", "alumni", "unspecified"], description: "The heading it sits under; unspecified when the page has no such separation." }, source_id: { type: "string" } }, required: ["company_name", "section", "source_id"] } },
      },
    },
  };
  if (fields?.length) { const keep = new Set(fields); for (const k of Object.keys(tool.input_schema.properties)) if (!keep.has(k)) delete (tool.input_schema.properties as Record<string, unknown>)[k]; }
  return tool;
}

export function buildFirmExtractionRequest(firm: FirmInput, sources: LabeledSource[], model: string, fields?: string[]) {
  const system = [
    `You read the pages of ONE investment firm — ${firm.name} (${firm.website}) — and record only what they state about the firm itself.`,
    "RULES. (1) Every value cites a source_id and an evidence_quote copied WORD FOR WORD from that source. No quote, no value. Do not paraphrase, do not translate a quote.",
    "(2) The firm must be the subject. A quote about a portfolio company, a partner's past employer or another firm is not evidence about the firm.",
    "(3) Omit anything the sources do not state. Do not infer a stage from a check size, a sector from a company, a city from a phone number.",
    "(4) thesis_points: the firm's investment thesis, one idea per point, each with the quote that carries it. (5) offices: list EVERY office address the pages show, each with city AND country and the line that carries it. headquarters: ONLY when a page says in words that the firm is headquartered / based / has its head office there; never pick the headquarters from a list of addresses.",
    "(5) aum, check_size: copy the figure exactly as written (\"over $1B\"); as_of is the date THE SOURCE gives, never today's date; leave it empty when none.",
    "(6) partners: every person the team page lists as part of the investing team, with the title exactly as written. Full names only; skip a person shown with a first name only. A person's title may be only in the image's alt text or caption (\"![Headshot of Jane Smith, Co-Founder and Managing Partner]\"): use it, and quote that text.",
    "(7) portfolio: every company shown. section is the heading it sits under (Exits, Alumni, Current …); unspecified when the page has no headings. Names only as the page shows them.",
    "(8) Pages in other languages are provided with an English translation after '[English translation]'; quote the English text.",
  ].join("\n");
  const user = `SOURCES\n${formatSourcesForPrompt(sources)}\n\nCall save_firm_extraction.`;
  return requestFor({ max_tokens: 16000, temperature: 0, system, tools: [firmExtractionTool(fields)], tool_choice: { type: "tool" as const, name: "save_firm_extraction" }, messages: [{ role: "user" as const, content: user }] }, model);
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const bySrc = (sources: LabeledSource[]): Record<string, EvidenceSource & LabeledSource> => Object.fromEntries(sources.map((s) => [s.source_id, s]));
/** "New York, NY" names a US place: city + a US state (code or name) counts as the two parts. */
const US_STATES = "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming";
const tokens = (s: string) => normalizeForMatch(s);
/** A restated thesis point is supported when at least 80% of its content words are in its quote (by their first five letters): the platform writes the point, the firm's words must carry it. */
const STOP = new Set("that this with from they their them have been will into more most than then also what when which where who whom does done each both such only over very about after before under between while these those there here your ours firm firms".split(" "));
export function supportedByQuote(point: string, quote: string, firmName = ""): boolean {
  const stem = (w: string) => w.replace(/(?:ing|ed|es|s|ly)$/, "").slice(0, 5), name = new Set(tokens(firmName).split(" "));
  const words = tokens(point).split(" ").filter((w) => w.length >= 4 && !STOP.has(w) && !name.has(w));
  if (words.length === 0) return false;
  const q = new Set(tokens(quote).split(" ").map(stem));
  return words.filter((w) => q.has(stem(w))).length / words.length >= 0.8;
}
/** The quote stands inside quotation marks in its source: someone's words ("…" said a partner), not the firm's own statement. */
export function isQuotedSpeech(content: string, quote: string): boolean {
  const i = content.indexOf(quote.trim()); if (i < 0) return false;
  const before = content.slice(Math.max(0, i - 4), i).replace(/[\s*_#>-]+$/g, ""), after = content.slice(i + quote.trim().length, i + quote.trim().length + 4).replace(/^[\s*_]+/g, "");
  return /[“"‘]$/.test(before) && /^[”"’]/.test(after);
}
/** The quote speaks for the firm: it says we / our / us, or names the firm. "They are often early to categories others won't touch" is about founders. */
export const speaksForFirm = (quote: string, firmName: string): boolean => /\b(we|our|us)\b/i.test(quote) || quote.toLowerCase().includes((firmName.split(/\s+/)[0] ?? "").toLowerCase());
/** The item as a whole word (or phrase) of the text: "AI" is not in "Domain". */
const wordsOf = (x: string): string => tokens(x).replace(/(^|\s)\.+|\.+(?=\s|$)/g, "$1");     // a full stop at the end of a word is not part of it ("climate.")
const hasWord = (text: string, item: string): boolean => { const t = wordsOf(item); return !!t && (" " + wordsOf(text) + " ").includes(" " + t + " "); };
/** Where the name starts in the card (case-insensitive; 0 when the spelling differs in punctuation). */
const normIndex = (card: string, name: string): number => Math.max(0, card.toLowerCase().indexOf(name.toLowerCase()));
/** A person's card: the line with the name, one line before and two after, as the page has them (name and title are often on separate lines). Null if the name is not on the page or the text is not verbatim. */
export function personCard(content: string, name: string): string | null {
  const nt = normalizeForMatch(name); if (!nt) return null;
  const lines = content.split(/\r?\n/), i = lines.findIndex((l) => normalizeForMatch(l).includes(nt)); if (i < 0) return null;
  const card = lines.slice(Math.max(0, i - 1), i + 3).map((l) => l.trim()).filter(Boolean).join("\n").slice(0, 2000);
  return quoteMatchesSource(card, content).matched ? card : null;
}
/** An address is on the page when written as is, or (a link) when its path is: Jina writes "/apply" where the model sees "https://x.com/apply". */
const onPage = (u: string, content: string): boolean => { const a = u.replace(/^mailto:/, ""); if (content.includes(a)) return true; if (!/^https?:/i.test(a)) return false; try { const p = new URL(a).pathname.replace(/\/+$/, ""); return p.length > 1 && content.includes(p); } catch { return false; } };

/** The firm's own facts: never taken from a page about a portfolio company or a news item unless the quote speaks of the firm (opens with we / our / us / its name). */
/** A news item, or one company's page of the portfolio (/portfolio/acme): a deal or a company, not the firm's own policy. (/investments, /portfolio themselves often state the approach: allowed.) */
export const notAPolicyPage = (url: string): boolean => { const k = kindOfPath(url); if (k === "news") return true; if (k !== "portfolio") return false; try { return new URL(url).pathname.split("/").filter(Boolean).length >= 2; } catch { return false; } };
/** A list of "# tag # tag" (a blog's or a feed's tags) or a numbered navigation ("Making (01) Moving (02)") is not the firm's sectors (BoxGroup, Maniv). */
export const isTagOrNavList = (quote: string): boolean => ((quote ?? "").match(/#\s?\w/g) ?? []).length >= 3 || ((quote ?? "").match(/\(\s?0?\d{1,2}\s?\)/g) ?? []).length >= 3;
/** AUM is stated as AUM / assets / capital under management: "$900M Fund VIII", "closes its 6th fund at €175M", "$9B in realized returns" and a bare "$1.2B" are not it. */
export const statesAum = (quote: string): boolean => /\b(aum|assets?\s+under\s+management|under\s+management|manag(?:e|es|ing|ed)\b[^.]{0,40}(?:capital|assets|\$|€|£|billion|million)|(?:billion|million|[$€£]\s?\d[\d.,]*\s?[bm])\s+(?:in|of)\s+(?:assets|capital)|assets\b)/i.test(quote ?? "");
/** The quote is a client's / a portfolio company's words about the firm (a markdown link to a company page of the portfolio): a testimonial, not the firm's policy. */
export const isTestimonial = (quote: string): boolean => /\]\(\s*https?:\/\/[^)\s]*\/(portfolio|companies|investments|our-companies|case-studies?)\/[^)\s]+/i.test(quote ?? "");
/** Where the firm INVESTS (not where its teams or offices are): the quote must speak of investing / backing / its companies, not only of "teams in …". */
export const aboutWhereFirmInvests = (quote: string): boolean => /\b(invest\w*|back\w*|focus\w*|portfolio|companies|founders|startups|start-ups|entrepreneurs)\b/i.test(quote ?? "") ;
export const POLICY_FIELDS = new Set(["stages", "sectors", "geographies", "check_size", "stage_band"]);
export const FIRM_FACTS = new Set(["founded_year", "origin_year", "stage_band", "aum", "check_size", "stages", "sectors", "geographies", "headquarters", "office", "accepts_pitches", "investor_type"]);
export const opensAboutFirm = (quote: string, firmName: string, strict = false): boolean => { const q = quote.trim().toLowerCase(); return /^(we|our|us)\b/.test(q) || (strict ? q.startsWith(firmName.toLowerCase()) : q.split(/\s+/).slice(0, 3).join(" ").includes((firmName.split(/\s+/)[0] ?? "").toLowerCase())); };
export function processFirmExtractionResponse(rawInput: unknown, sources: LabeledSource[], firm: FirmInput, opts: { scanStages?: boolean } = {}): FirmExtraction {
  const raw = (sanitizeModelOutput(rawInput) ?? {}) as Record<string, any>;
  const map = bySrc(sources);
  const out: FirmExtraction = { accepted: [], dropped: [], partners: [], portfolio: [], flags: [] };
  const drop = (field: string, value: unknown, reason: string, quote?: string) => out.dropped.push({ field, value: typeof value === "string" ? value.slice(0, 120) : JSON.stringify(value)?.slice(0, 120) ?? "", reason, ...(quote ? { quote: quote.slice(0, 300) } : {}) });
  const subjectOk = (quote: string, src: LabeledSource) => src.source_type === "company_site" || sentenceNamesCompany(quote, firm.name);
  const accept = (field: string, value: string, c: { source_id: string; evidence_quote: string }, extra?: Record<string, string>) => {
    const src = map[c.source_id]; const q = quotePair(c.evidence_quote, src);
    out.accepted.push({ field, value, source_id: c.source_id, source_url: src.url, source_type: src.source_type, quote: c.evidence_quote, quote_original: q.original, quote_translated: q.translated, extra });
  };
  /** The shared gate: the source exists, the quote is in it, the subject is the firm. Returns the source or drops. */
  const gate = (field: string, value: unknown, c: any, needValueInQuote = true): LabeledSource | null => {
    if (!c || typeof c !== "object" || !str(c.source_id) || !str(c.evidence_quote)) { drop(field, value, "no_source_or_quote"); return null; }
    const v = verifyEvidence({ field, value: str(typeof value === "boolean" ? "" : value) || "x", source_id: c.source_id, evidence_quote: c.evidence_quote }, map);
    const reason = !v.verified && !(v.drop_reason === "value_not_in_quote" && !needValueInQuote) ? v.drop_reason : undefined;
    if (reason) { drop(field, value, reason); return null; }
    const src = map[c.source_id];
    if (!subjectOk(c.evidence_quote, src)) { drop(field, value, "subject_not_the_firm"); return null; }
    // a firm's POLICY (stages, sectors, geographies, check size) is never read from a news or portfolio page: a deal there ("led the $10.5M Series A of X") is a deal, not a policy
    if (POLICY_FIELDS.has(field) && isTestimonial(str(c.evidence_quote))) { drop(field, value, "testimonial_not_the_firms_policy", str(c.evidence_quote)); return null; }
    if (POLICY_FIELDS.has(field) && notAPolicyPage(src.url)) { drop(field, value, "policy_is_not_taken_from_a_news_or_portfolio_page", str(c.evidence_quote)); return null; }
    // what a portfolio company's or a news page says about itself (its founding year, its offices) is not the firm's: only a quote that opens with we / our / the firm's name is
    if (FIRM_FACTS.has(field) && /^(portfolio|news)$/.test(kindOfPath(src.url)) && !opensAboutFirm(str(c.evidence_quote), firm.name, true)) { drop(field, value, "about_a_company_on_a_portfolio_or_news_page", str(c.evidence_quote)); return null; }
    return src;
  };

  // investor type: a hint compared with Aviv's type, never written over it
  if (raw.investor_type) { const t = str(raw.investor_type.value); if (!(INVESTOR_TYPES as readonly string[]).includes(t)) drop("investor_type", t, "unknown_type"); else if (!TYPE_WORDS[t].test(str(raw.investor_type.evidence_quote))) drop("investor_type", t, "quote_does_not_say_it"); else if (gate("investor_type", t, raw.investor_type, false)) { accept("investor_type", t, raw.investor_type); if (firm.given_type && firm.given_type !== t) out.flags.push(`type_differs: Aviv says ${firm.given_type}, the site says ${t} — shown to Aviv, not changed`); } }
  // thesis: the platform's own points, each carried by a verbatim quote of the firm (owner, 2026-12-01)
  { const seenP = new Set<string>(); let n = 0;
    for (const t of ensureArray<any>(raw.thesis_points)) { const point = str(t.point), q = str(t.evidence_quote);
      if (n >= 4) break;
      if (point.split(/\s+/).filter(Boolean).length > 30 || point.split(/\s+/).filter(Boolean).length < 3) { drop("thesis_point", point, "point_not_3_to_30_words", q); continue; }
      if (/\b(we|our|us)\b/i.test(point)) { drop("thesis_point", point, "point_not_in_the_third_person", q); continue; }
      if (q.split(/\s+/).filter(Boolean).length < 5) { drop("thesis_point", point, "quote_too_short", q); continue; }
      if (!speaksForFirm(q, firm.name)) { drop("thesis_point", point, "quote_is_not_about_the_firm", q); continue; }
      { const ts = map[str(t.source_id)]; if (ts && isQuotedSpeech(ts.content, q)) { drop("thesis_point", point, "quote_is_someones_words", q); continue; } }
      const tsrc = gate("thesis_point", point, { ...t, evidence_quote: q }, false); if (!tsrc) continue;
      if (/^(portfolio|news)$/.test(kindOfPath(tsrc.url)) && !(/^(we|our|us)\b/i.test(q) || hasWord(q.split(/\s+/).slice(0, 3).join(" "), firm.name.split(/\s+/)[0]))) { drop("thesis_point", point, "about_another_company_on_a_portfolio_or_news_page", q); continue; }   // the quote must open with we / our / the firm's name
      if (!supportedByQuote(point, q, firm.name)) { drop("thesis_point", point, "point_not_supported_by_its_quote", q); continue; }
      const k = tokens(point); if (seenP.has(k)) continue; seenP.add(k); n++;
      accept("thesis_point", point, { ...t, evidence_quote: q }); } }
  // the firm's own pages are read for a sentence that STATES stages ("We are active partners at seed, Series A, and growth"): not only the sentence the model chose (owner review: BCV, Goodwater, Z47)
  if (opts.scanStages) { const first = (firm.name.split(/\s+/)[0] ?? "").toLowerCase(); let added = 0; const have0 = new Set(out.accepted.filter((x) => x.field === "stages").flatMap((x) => x.value.split(" | ")));
    for (const src of sources) { if (added >= 2 || /^(portfolio|news)$/.test(kindOfPath(src.url))) continue;
      for (const sent of src.content.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim())) { if (added >= 2) break;
        if (sent.length < 25 || sent.length > 320 || !(/\b(we|our|us)\b/i.test(sent) || sent.toLowerCase().includes(first)) || !/\b(invest\w*|back\w*|partner\w*|stages?|write|fund\w*)\b/i.test(sent)) continue;
        const st = stagesFromQuote(sent); if (st.length < 2 || st.every((x) => have0.has(x))) continue;
        accept("stages", st.join(" | "), { source_id: src.source_id, evidence_quote: sent }); st.forEach((x) => have0.add(x)); added++; } } }
  // the same for what a thesis quote says in passing: a check size, the places the founders it backs come from (Inovia, Red Dot, Oak: owner review)
  { const tq = out.accepted.filter((x) => x.field === "thesis_point" && !notAPolicyPage(x.source_url));
    if (!out.accepted.some((x) => x.field === "check_size")) for (const t of tq) { const cs = checkSizeFromQuote(t.quote); if (cs) { accept("check_size", cs, { source_id: t.source_id, evidence_quote: t.quote }); break; } }
    const haveG = new Set(out.accepted.filter((x) => x.field === "geographies").flatMap((x) => x.value.split(" | ")));
    for (const t of tq) { const g = geographiesFromQuote(t.quote).filter((x) => !haveG.has(x)); if (g.length) { accept("geographies", g.join(" | "), { source_id: t.source_id, evidence_quote: t.quote }); g.forEach((x) => haveG.add(x)); } } }
  // every quote the firm gave is read for stages, not only the one of the field ("Goodwater: ... at every stage" sits in a thesis quote)
  if (!out.accepted.some((x) => x.field === "stage_band")) { const b = out.accepted.filter((x) => x.field === "thesis_point").find((t) => stageBandFromQuote(t.quote)); if (b) accept("stage_band", "early", { source_id: b.source_id, evidence_quote: b.quote }); }
  { const have = new Set(out.accepted.filter((x) => x.field === "stages").flatMap((x) => x.value.split(" | ")));
    for (const t of out.accepted.filter((x) => x.field === "thesis_point")) { const st = stagesFromQuote(t.quote).filter((x) => !have.has(x)); if (st.length) { accept("stages", st.join(" | "), { source_id: t.source_id, evidence_quote: t.quote }); st.forEach((x) => have.add(x)); } } }
  let hqSrc: LabeledSource | null = null;
  // offices: every address the pages show. headquarters: only when a page SAYS so; an address alone is an office (owner, 2026-12-01).
  const seenOffice = new Set<string>();
  const acceptOffice = (city: string, country: string, o: any, address = "") => {
    const q = str(o.evidence_quote), countryLevel = !!city && tokens(city) === tokens(country), label = countryLevel ? normCountry(country) : `${city}, ${normCountry(country)}`;   // "India, India" is the page naming a country: a country-level office
    if (!city || !country) { drop("office", label, "needs_city_and_country", q); return; }
    const osrc = gate("office", city, o);
    if (!osrc) return;
    if (/^(portfolio|news)$/.test(kindOfPath(osrc.url))) { drop("office", label, "source_is_a_portfolio_or_news_page", q); return; }
    const usState = /^(united states|usa|us|u\.s\.a?\.?)$/i.test(country) && new RegExp(`${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\W{1,3}(?:${US_STATES})\\b`, "i").test(q);
    const countryInQuote = hasWord(q, country) || (country.length <= 3 && new RegExp(`\\b${country}\\b`).test(q)) || usState || HQ_EXPLICIT.test(q);   // when not: the model's country, marked
    const key = tokens(label); if (seenOffice.has(key)) return; seenOffice.add(key);
    accept("office", label, o, { city: countryLevel ? "" : city, country: normCountry(country), ...(countryLevel ? { level: "country" } : {}), ...(countryInQuote ? {} : { country_basis: "given_by_model_not_in_quote" }), ...(address ? { address } : {}), ...(HQ_EXPLICIT.test(q) ? { labeled_hq: "yes" } : {}) });
  };
  for (const o of ensureArray<any>(raw.offices)) acceptOffice(str(o.city), str(o.country), o, str(o.address));
  if (raw.headquarters) { const h = raw.headquarters, city = str(h.city), country = str(h.country), q = str(h.evidence_quote);
    if (!city || !country) drop("headquarters", `${city}, ${country}`, "needs_city_and_country", q);
    else if (!HQ_EXPLICIT.test(q)) acceptOffice(city, country, h);                                // no explicit statement: it is an office, the headquarters stays empty
    else if ((hqSrc = gate("headquarters", city, h))) { if (/^(portfolio|news)$/.test(kindOfPath(hqSrc.url))) drop("headquarters", `${city}, ${country}`, "source_is_a_portfolio_or_news_page", q); else if (!hasWord(q, city)) drop("headquarters", `${city}, ${country}`, "city_not_in_quote", q); else accept("headquarters", `${city}, ${normCountry(country)}`, h, { city, country: normCountry(country), basis: "stated" }); } }
  // founded year
  if (raw.founded_year && Number(raw.founded_year.value) > 0) { const y = Number(raw.founded_year.value); if (!Number.isInteger(y) || y < 1800 || y > new Date().getFullYear()) drop("founded_year", raw.founded_year.value, "implausible_year"); else if (!FOUNDING_WORDS.test(str(raw.founded_year.evidence_quote))) drop("founded_year", y, "quote_is_not_a_founding_statement"); else if (PREDECESSOR.test(str(raw.founded_year.evidence_quote))) { if (gate("origin_year", y, raw.founded_year)) accept("origin_year", String(y), raw.founded_year); }   // a predecessor's year: earlier roots; founded stays empty unless the page states the spin-out year
  else if (gate("founded_year", y, raw.founded_year)) accept("founded_year", String(y), raw.founded_year); }
  // stages: each stage must be named in the quote; sectors / geographies: each item must appear in the quote
  if (raw.origin_year && Number(raw.origin_year.value) > 0) { const y = Number(raw.origin_year.value); if (!Number.isInteger(y) || y < 1800 || y > new Date().getFullYear()) drop("origin_year", raw.origin_year.value, "implausible_year"); else if (!(FOUNDING_WORDS.test(str(raw.origin_year.evidence_quote)) || /\b(root|origin|histor|dating back|tracing|heritage)/i.test(str(raw.origin_year.evidence_quote)))) drop("origin_year", y, "quote_is_not_a_founding_statement", str(raw.origin_year.evidence_quote)); else if (gate("origin_year", y, raw.origin_year)) accept("origin_year", String(y), raw.origin_year); }
  // stages: what the QUOTE states (a range gives every stage in it), not the model's list; the same is read from every thesis quote below
  if (raw.stages && unknownRangeStart(str(raw.stages.evidence_quote))) { const t = unknownRangeStart(str(raw.stages.evidence_quote)); drop("stages", ensureArray<string>(raw.stages.value).join(", "), `range_starts_with_a_term_not_in_the_dictionary: ${t}`, str(raw.stages.evidence_quote)); out.flags.push(`stages: the range starts with "${t}" (not a stage word we know): not cut, not accepted: for a person`); }
  else if (raw.stages) { const q = str(raw.stages.evidence_quote), st = stagesFromQuote(q);
    if (!st.length && stageBandFromQuote(q)) { if (gate("stage_band", "early", raw.stages, false)) accept("stage_band", "early", raw.stages); }
    else if (!st.length) drop("stages", ensureArray<string>(raw.stages.value).join(", "), "stage_not_in_quote", q);
    else { if (gate("stages", st.join(", "), raw.stages, false)) accept("stages", st.join(" | "), raw.stages); if (stageBandFromQuote(q) && !out.accepted.some((x) => x.field === "stage_band")) accept("stage_band", "early", raw.stages); } }
  for (const f of ["sectors", "geographies"] as const) if (raw[f]) { const q = str(raw[f].evidence_quote); if (f === "sectors" && isTagOrNavList(q)) { ensureArray<string>(raw[f].value).map(str).filter(Boolean).forEach((x) => drop(f, x, "tags_or_navigation_are_not_sectors", q)); continue; } const items = ensureArray<string>(raw[f].value).map(str).filter((x) => x && !/^(other|others|and other|more)\b/i.test(x)); const aboutInvesting = f !== "geographies" || aboutWhereFirmInvests(q); if (!aboutInvesting) { items.forEach((s) => drop(f, s, "quote_is_not_about_where_the_firm_invests", q)); continue; } const ok = items.filter((s) => hasWord(q, s)); items.filter((s) => !ok.includes(s)).forEach((s) => drop(f, s, "item_not_in_quote")); if (ok.length && gate(f, ok.join(", "), raw[f], false)) accept(f, ok.join(" | "), raw[f]); }
  // check size, AUM (as written; the date only from the source)
  if (raw.check_size) { const v = str(raw.check_size.value); if (v && gate("check_size", v, raw.check_size)) accept("check_size", v, raw.check_size); }
  if (raw.aum && str(raw.aum.value) && !statesAum(str(raw.aum.evidence_quote))) drop("aum", str(raw.aum.value), "quote_does_not_say_assets_under_management", str(raw.aum.evidence_quote));
  else if (raw.aum) { const v = str(raw.aum.value); if (v && gate("aum", v, raw.aum)) { const asOf = str(raw.aum.as_of); const inQuote = dateInSentence(str(raw.aum.evidence_quote))?.iso ?? (/\b(19|20)\d{2}\b/.exec(str(raw.aum.evidence_quote))?.[0] ?? ""); const date = asOf && str(raw.aum.evidence_quote).includes(asOf.slice(0, 4)) ? asOf : inQuote; accept("aum", v, raw.aum, { as_of: date }); if (!date) out.flags.push("aum_without_a_source_date"); } }
  // pitch form / general address (a url that must be on the page)
  if (raw.accepts_pitches) { const u = str(raw.accepts_pitches.pitch_url); const src = map[str(raw.accepts_pitches.source_id)]; if (!u) drop("accepts_pitches", "", "no_address"); else if (!src || !onPage(u, src.content)) drop("accepts_pitches", u, "address_not_in_source"); else if (/^[^@]+@[^@]+$/.test(u.replace(/^mailto:/, "")) && /^(?:[a-z]+\.[a-z]+|[a-z]+[0-9]*)@/i.test(u.replace(/^mailto:/, "")) && !/^(info|hello|hi|contact|contactus|contact-us|enquiries|enquiry|inquiries|inquiry|general|mail|office|admin|support|press|media|pr|marketing|partnerships|startups|founders|apply|funding|pitch|pitches|submit|deals|dealflow|ideas|team|invest|investors|ir)@/i.test(u.replace(/^mailto:/, ""))) drop("accepts_pitches", u, "personal_address_not_collected"); else if (gate("accepts_pitches", u, raw.accepts_pitches, false)) { const pitchWords = /\b(pitch|submit|send us|deck|business plans?|new ideas)\b/i.test(str(raw.accepts_pitches.evidence_quote)); { const isEmail = /^(mailto:)?[^@\s]+@[^@\s]+$/.test(u); if (!pitchWords && !isEmail) drop("accepts_pitches", u, "only_a_link_to_a_contact_page", str(raw.accepts_pitches.evidence_quote)); else accept(pitchWords ? "accepts_pitches" : "general_contact", u, raw.accepts_pitches); } } }
  // partners
  const seen = new Set<string>();
  for (const p of ensureArray<any>(raw.partners)) {
    const name = str(p.full_name), title = str(p.title), q = str(p.evidence_quote), src = map[str(p.source_id)];
    if (!isFullName(name)) { drop("partner", name, "not_a_full_name", `${title} | ${q}`); continue; }
    // the person's quote, or (when the name and the title sit on separate lines of the person's card) the card itself: the name's line and the lines next to it, verbatim from the page
    let quote = q, okQuote = !!(src && q && quoteMatchesSource(q, src.content).matched && hasWord(q, name));
    let titleOk = okQuote && !!title && hasWord(q, title) && !isGroupLabel(title);
    if (src && (!okQuote || !titleOk)) { const card = personCard(src.content, name); if (card) { const at = Math.max(0, normIndex(card, name) - 80); quote = card.slice(at, at + 600); okQuote = true; titleOk = !!title && hasWord(card, title) && !isGroupLabel(title); } }
    if (!okQuote) { drop("partner", name, !src || !q || !quoteMatchesSource(q, src.content).matched ? "quote_not_in_source" : "name_not_in_quote", `${title} | ${q}`); continue; }
    // the name is on the page but the title is not next to it (or is a group label such as "Early"): the person is kept, the role is unknown and never counted
    if (seen.has(tokens(name))) continue; seen.add(tokens(name));
    const role: RoleClass = titleOk ? partnerClass(title, firm.name) : "unknown", seniority: Seniority = titleOk ? seniorityOf(title, firm.name) : "unknown";
    out.partners.push({ full_name: name, title: titleOk ? title : "", role_class: role, seniority, counted: seniority === "senior_investor", background: str(p.background), source_id: src.source_id, source_url: src.url, quote });
  }
  // portfolio: the name must be on the page; active / exited only when the site separates them
  const items = ensureArray<any>(raw.portfolio).map((p) => ({ name: str(p.company_name), section: str(p.section) || "unspecified", sid: str(p.source_id) })).filter((p) => p.name && p.name.length <= 60 && !/https?:/.test(p.name));
  const exitish = (s: string) => s === "exits" || s === "alumni", activeish = (s: string) => s === "portfolio" || s === "current";
  const separated = items.some((i) => exitish(i.section)) && items.some((i) => activeish(i.section));
  const seenC = new Set<string>();
  for (const i of items) { const src = map[i.sid]; if (!src) { drop("portfolio", i.name, "source_not_found"); continue; } if (!hasWord(src.content, i.name)) { drop("portfolio", i.name, "name_not_on_the_page"); continue; } if (seenC.has(tokens(i.name))) continue; seenC.add(tokens(i.name));
    out.portfolio.push({ company_name: i.name, section: i.section, status: separated ? (exitish(i.section) ? "exited" : "active") : "listed_in_portfolio", source_id: src.source_id, source_url: src.url }); }
  if (items.length && !separated) out.flags.push("portfolio_not_separated_into_active_and_exited: all rows are listed_in_portfolio with the scan date");
  for (const d of out.dropped) if (!d.quote) { const c = (raw as any)?.[d.field === "partner" ? "partners" : d.field]; const eq = c && typeof c === "object" && !Array.isArray(c) ? str(c.evidence_quote) : ""; if (eq) d.quote = eq.slice(0, 300); }
  return out;
}

/** The thin API wrapper (not unit-tested: it needs a key). */
export async function extractFirm(client: Anthropic, model: string, firm: FirmInput, sources: LabeledSource[], fields?: string[]): Promise<{ result: FirmExtraction; usage: { inputTokens: number; outputTokens: number; cacheWriteTokens?: number; cacheReadTokens?: number }; stopReason: string | null }> {
  const res = await client.messages.create(buildFirmExtractionRequest(firm, sources, model, fields) as any) as Anthropic.Message;
  const tool = res.content.find((b) => b.type === "tool_use") as { input?: unknown } | undefined;
  const u = res.usage as any;
  return { result: processFirmExtractionResponse(tool?.input ?? {}, sources, firm, { scanStages: !fields?.length || fields.includes("stages") }), usage: { inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0, cacheReadTokens: u.cache_read_input_tokens ?? 0 }, stopReason: res.stop_reason };
}

/** The fields in focused calls: one small question at a time (a long list is not squeezed out by the others — measured: whole-firm calls returned fewer people than a call for people alone). */
export const FIELD_GROUPS: string[][] = [
  ["investor_type", "founded_year", "origin_year", "stages", "sectors", "geographies", "check_size", "aum", "accepts_pitches", "headquarters"],
  ["partners"], ["offices"], ["thesis_points"], ["portfolio"],
];

export function mergeExtractions(parts: FirmExtraction[]): FirmExtraction {
  return { accepted: parts.flatMap((p) => p.accepted), dropped: parts.flatMap((p) => p.dropped), partners: parts.flatMap((p) => p.partners), portfolio: parts.flatMap((p) => p.portfolio), flags: [...new Set(parts.flatMap((p) => p.flags))] };
}

/** All the fields, one focused call per group, on the same pages; the answers are merged and the usage added up. */
export async function extractFirmFocused(client: Anthropic, model: string, firm: FirmInput, sources: LabeledSource[], groupsAsked: string[][] = FIELD_GROUPS) {
  const groups = groupsAsked.length ? groupsAsked : FIELD_GROUPS;                 // an empty list means ALL the groups, never none
  const parts: FirmExtraction[] = []; const usage = { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0 }; let stopReason: string | null = null;
  for (const g of groups) {
    const r = await extractFirm(client, model, firm, sources, g); parts.push(r.result);
    usage.inputTokens += r.usage.inputTokens; usage.outputTokens += r.usage.outputTokens; usage.cacheWriteTokens += r.usage.cacheWriteTokens ?? 0; usage.cacheReadTokens += r.usage.cacheReadTokens ?? 0;
    if (r.stopReason === "max_tokens") stopReason = "max_tokens";
  }
  return { result: mergeExtractions(parts), usage, stopReason: stopReason ?? "end_turn" };
}
