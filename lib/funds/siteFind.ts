/**
 * lib/funds/siteFind.ts — which search result is a fund's OWN website. Pure. A search result is a candidate only when its domain is not a directory, a database, a news site or a social network,
 * and the firm's name shows in the domain or in the title. The best candidate is then checked by checkSite (status, same domain, the name on the page); a person confirms the flagged ones.
 */
import { hostOf, registrable, nameTokens } from "./siteCheck.ts";

/** Sites ABOUT funds, never a fund's own site (and the data sources we do not use: PitchBook, Crunchbase, LinkedIn). */
export const NOT_A_FUND_SITE = new Set([
  "linkedin.com", "crunchbase.com", "pitchbook.com", "facebook.com", "twitter.com", "x.com", "instagram.com", "youtube.com", "wikipedia.org", "bloomberg.com", "reuters.com", "forbes.com", "techcrunch.com",
  "medium.com", "substack.com", "github.com", "angel.co", "wellfound.com", "signal.nfx.com", "dealroom.co", "tracxn.com", "cbinsights.com", "owler.com", "zoominfo.com", "rocketreach.co", "apollo.io",
  "glassdoor.com", "indeed.com", "yelp.com", "sec.gov", "opencorporates.com", "globaldata.com", "cbinsights.com", "golden.com", "failory.com", "vcsheet.com", "openvc.app", "visible.vc", "wsj.com", "ft.com",
  "businesswire.com", "prnewswire.com", "globenewswire.com", "venturebeat.com", "axios.com", "sifted.eu", "calcalistech.com", "geektime.com", "ctech.com", "finsmes.com", "eu-startups.com", "crn.com", "pehub.com",
]);
export const isFundSiteCandidate = (url: string): boolean => { const h = registrable(hostOf(url)); return !!h && !NOT_A_FUND_SITE.has(h); };

export interface Hit { url: string; title?: string }
export interface Candidate { url: string; score: number }

/** Candidates in order of how well the name fits the domain / the title; a result without the name in either is not one. */
export function rankSites(name: string, hits: Hit[]): Candidate[] {
  const toks = nameTokens(name), seen = new Set<string>(), out: Candidate[] = [];
  hits.forEach((h, i) => {
    if (!isFundSiteCandidate(h.url)) return;
    const dom = registrable(hostOf(h.url)), label = dom.split(".")[0].replace(/[^a-z0-9]/g, ""), title = (h.title ?? "").toLowerCase();
    if (seen.has(dom)) return; seen.add(dom);
    const inDomain = toks.some((t) => label.includes(t.replace(/[^a-z0-9]/g, ""))), inTitle = toks.some((t) => title.includes(t));
    if (!inDomain && !inTitle) return;
    const squashed = name.toLowerCase().replace(/[^a-z0-9]/g, "");
    out.push({ url: `https://${hostOf(h.url).replace(/^www\./, "www.")}`.replace(/^https:\/\/(?!www\.)/, "https://"), score: (inDomain ? 3 : 0) + (inTitle ? 1 : 0) + (label === squashed || squashed.startsWith(label) ? 2 : 0) - i * 0.1 });
  });
  return out.sort((a, b) => b.score - a.score);
}
