/**
 * lib/funds/siteCheck.ts — is the website a firm's own site? Pure parts (title, name tokens, parked / redirect checks) plus one fetch wrapper.
 * A site is "OK" only when it answers 200, stays on the same registrable domain, shows the firm's name on the page, and is not a parked page.
 * Anything else is a flag for a person: some real sites block bots (403) or render with JavaScript (thin page), so a flag is not a verdict.
 */
const STOP = new Set(["capital", "ventures", "venture", "partners", "partner", "vc", "fund", "the", "and", "group", "management", "equity", "growth"]);
export const nameTokens = (name: string): string[] => {
  const t = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((x) => x.length > 1 && !STOP.has(x));
  return t.length ? t : [name.toLowerCase().replace(/[^a-z0-9]/g, "")];
};
export const titleOf = (html: string): string => (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
export const textOf = (html: string): string => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/\s+/g, " ").toLowerCase();
const CC_SECOND = /^(co|com|org|net|gov|ac)$/;
export const registrable = (host: string): string => { const p = host.toLowerCase().replace(/^www\./, "").split("."); return p.slice(-(p.length >= 3 && CC_SECOND.test(p[p.length - 2]) ? 3 : 2)).join("."); };
export const hostOf = (url: string): string => { try { return new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).hostname; } catch { return ""; } };
export const looksParked = (text: string): boolean => /domain (is )?for sale|buy this domain|this domain (may be|is) for sale|hugedomains|sedo\.com|parked (free|domain)|godaddy\.com\/domains/.test(text.slice(0, 4000));

export interface SiteResult { name: string; url: string; status: number | "ERR"; final: string; title: string; words: number; name_on_page: boolean | null; other_domain: boolean; parked: boolean; flags: string[] }
export function judge(name: string, url: string, status: number | "ERR", finalUrl: string, html: string, error = ""): SiteResult {
  const text = textOf(html), title = titleOf(html), flags: string[] = [];
  const other = !!finalUrl && registrable(hostOf(finalUrl)) !== registrable(hostOf(url));
  const onPage = html ? nameTokens(name).some((t) => text.includes(t) || title.toLowerCase().includes(t)) : null;
  const words = text.split(" ").filter(Boolean).length, parked = !!html && looksParked(text);
  if (status !== 200) flags.push(`status ${status}${error ? " " + error : ""}`);
  if (other) flags.push(`redirects to ${finalUrl}`);
  if (onPage === false) flags.push("name not on the page");
  if (parked) flags.push("looks parked / for sale");
  if (status === 200 && words < 40) flags.push(`thin page (${words} words; a JavaScript site?)`);
  return { name, url, status, final: finalUrl, title, words, name_on_page: onPage, other_domain: other, parked, flags };
}
export async function checkSite(name: string, url: string, timeoutMs = 25_000): Promise<SiteResult> {
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(timeoutMs), headers: { "user-agent": "Mozilla/5.0 (compatible; AlphaMapSiteCheck/1.0)", accept: "text/html" } });
    return judge(name, url, res.status, res.url, (await res.text()).slice(0, 400_000));
  } catch (e) { return judge(name, url, "ERR", "", "", String((e as Error).message ?? e).slice(0, 80)); }
}
