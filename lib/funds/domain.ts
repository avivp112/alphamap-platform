/** The registrable domain of a website ("https://www.acme.vc/team" → "acme.vc"; "x.co.uk" keeps three labels). Pure. */
export function registrableDomain(website: string): string {
  let host = ""; try { host = new URL(/^[a-z]+:\/\//i.test(website) ? website : `https://${website}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
  const p = host.split("."); return p.slice(-(p.length >= 3 && /^(co|com|org|net|ac|gov)$/.test(p[p.length - 2]) ? 3 : 2)).join(".");
}
export const slugOf = (name: string): string => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
