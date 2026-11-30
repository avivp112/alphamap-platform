/**
 * lib/funds/firmPages.ts — which pages of a fund's own site are read: home, about, team, portfolio, news, strategy, contact, funds.
 * v2's company page list and sitemap scoring treat /portfolio and /customers as third-party pages (they are, for a company); for a fund they ARE the evidence.
 * The pure part (kinds, links) is tested; fetchFirmPages is the thin reader built on v2's readPageCached (Jina → Serper → direct → archive, with the search cache).
 */
import { readPageCached, looksLikeRealContent, type FetchedPage, type SearchProviderState } from "../enrichment/searchProviders.ts";
import { promptText } from "../enrichment/pageText.ts";
import { readRendered } from "./render.ts";

export type PageKind = "home" | "about" | "team" | "portfolio" | "news" | "strategy" | "contact" | "funds" | "other";
export const FIRM_PATHS = ["", "/about", "/about-us", "/info", "/team", "/people", "/our-team", "/portfolio", "/companies", "/investments", "/our-companies", "/strategy", "/approach", "/funds", "/news", "/contact"];

const KIND_RULES: Array<[PageKind, RegExp]> = [
  ["team", /\b(team|people|partners|our-people|leadership|who-we-are)\b/], ["portfolio", /\b(portfolio|companies|investments|our-companies|founders|alumni|exits)\b/],
  ["about", /\b(about|info|firm|story|who-we|mission)\b/], ["strategy", /\b(strategy|approach|thesis|focus|how-we|what-we|incubations?|programs?)\b/],
  ["news", /\b(news|press|insights|updates|announcements|media)\b/], ["funds", /\b(funds?|fund-[ivx0-9]+)\b/], ["contact", /\b(contact|offices|locations)\b/],
];
export function kindOfPath(url: string): PageKind {
  let p = ""; try { p = new URL(url).pathname.toLowerCase(); } catch { p = url.toLowerCase(); }
  if (p === "" || p === "/") return "home";
  // the section is the FIRST part of the path: /news/the-quantum-race-is-not-about-qubit-count is news, not about; only when the first part says nothing is the rest looked at
  const first = p.split("/").filter(Boolean)[0] ?? "";
  for (const [k, re] of KIND_RULES) if (re.test(first)) return k;
  for (const [k, re] of KIND_RULES) if (re.test(p)) return k;
  return "other";
}

const registrable = (host: string) => { const p = host.toLowerCase().replace(/^www\./, "").split("."); return p.slice(-(p.length >= 3 && /^(co|com|org|net|ac|gov)$/.test(p[p.length - 2]) ? 3 : 2)).join("."); };
/** Markdown / plain links of a page that stay on the site's own registrable domain. */
export function linksFromText(text: string, root: string): string[] {
  let base: URL; try { base = new URL(root); } catch { return []; }
  const out = new Set<string>();
  for (const m of text.matchAll(/\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)|(?<![(\w/])(https?:\/\/[^\s)>\]"']+)/g)) {
    const raw = m[1] ?? m[2]; if (!raw) continue;
    try { const u = new URL(raw, base); if (registrable(u.hostname) !== registrable(base.hostname)) continue; if (/\.(jpe?g|png|gif|svg|webp|avif|ico|pdf|mp4|mov|webm|css|js|xml|zip)$/i.test(u.pathname)) continue; u.hash = ""; u.search = ""; out.add(u.toString().replace(/\/+$/, "")); } catch { /* not a url */ }
  }
  return [...out];
}

const ORDER: PageKind[] = ["team", "portfolio", "about", "strategy", "funds", "news", "contact"];
/** The pages worth reading that the home page links to: one or two per kind (the shortest path first), in the order the extraction needs them. */
export function pickFirmLinks(homeText: string, root: string, perKind = 2, max = 9): string[] {
  const byKind = new Map<PageKind, string[]>();
  for (const u of linksFromText(homeText, root)) { const k = kindOfPath(u); if (k === "other" || k === "home") continue; byKind.set(k, [...(byKind.get(k) ?? []), u]); }
  const out: string[] = [];
  for (const k of ORDER) for (const u of (byKind.get(k) ?? []).sort((a, b) => a.length - b.length).slice(0, perKind)) if (out.length < max) out.push(u);
  return out;
}

/** Characters of a page the model gets: a team or portfolio list is long and is the evidence itself. */
export const promptCharsForKind = (k: PageKind): number => (k === "team" ? 30_000 : k === "portfolio" ? 24_000 : k === "news" ? 3_000 : 6_000);
export interface FirmPage extends FetchedPage { kind: PageKind }

export async function fetchFirmPages(website: string, state: SearchProviderState, max = 10): Promise<FirmPage[]> {
  const root = (website.startsWith("http") ? website : `https://${website}`).replace(/\/+$/, "");
  const pages: FirmPage[] = []; const seen = new Set<string>(); let misses = 0, renderMode = false;
  const add = async (url: string): Promise<boolean> => {
    const key = url.replace(/\/+$/, ""); if (seen.has(key) || pages.length >= max) return false; seen.add(key);
    let read = await readPageCached(key || root, state);
    // a site built with JavaScript answers the plain reader with a shell: when the home page was thin, every page of the site is also read in a real browser (Jina's browser engine); a team or portfolio page that came back thin is read that way too
    if ((renderMode || /^(team|portfolio)$/.test(kindOfPath(key))) && (!read || read.text.length < (renderMode ? 1500 : 900))) { const t = await readRendered(key || root); if (t && t.length > (read?.text.length ?? 0)) read = { text: t, provider: "jina" } as never; }
    if (!read || !looksLikeRealContent(read.text)) return false;
    const kind = kindOfPath(key);
    const dup = pages.find((p) => p.content.slice(0, 600) === read.text.slice(0, 600));       // /team that renders the home page
    if (dup) { dup.also_urls = [...(dup.also_urls ?? []), key]; return true; }
    pages.push({ url: key, content: read.text.slice(0, 120_000), prompt_content: promptText(read.text.slice(0, 120_000), promptCharsForKind(kind)), provider: read.provider, kind });
    return true;
  };
  let homeOk = await add(root);
  if (!homeOk || pages[0].content.length < 1500) {                                              // a bare shell or nothing: try again in a browser, once
    renderMode = true; const t = await readRendered(root);
    if (t) { if (!homeOk) { seen.delete(root); homeOk = await add(root); } else if (t.length > pages[0].content.length) { pages[0].content = t.slice(0, 120_000); pages[0].prompt_content = promptText(t.slice(0, 120_000), promptCharsForKind("home")); pages[0].provider = "jina" as never; } }
  }
  if (!homeOk) return pages;
  const home = pages[0];
  for (const u of pickFirmLinks(home.content, root)) await add(u);
  // a home page that is a bare shell (script-built sites) links to nothing: the sitemap, when there is one, lists the pages
  if (home.content.length < 1500) { try { const sm = await readPageCached(`${root}/sitemap.xml`, state); if (sm) for (const u of pickFirmLinks(sm.text, root)) await add(u); } catch { /* no sitemap: the guessed paths below still run */ } }
  for (const path of FIRM_PATHS.slice(1)) { if (misses >= 5 || pages.length >= max) break; const have = pages.some((p) => kindOfPath(p.url) === kindOfPath(root + path)); if (have) continue; (await add(root + path)) ? (misses = 0) : misses++; }
  return pages;
}
