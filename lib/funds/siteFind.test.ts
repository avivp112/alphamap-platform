import { describe, it, expect } from "vitest";
import { rankSites, isFundSiteCandidate } from "./siteFind.ts";

describe("rankSites", () => {
  it("skips directories and social networks, keeps the firm's own domain first", () => {
    const r = rankSites("Lux Capital", [
      { url: "https://www.crunchbase.com/organization/lux-capital", title: "Lux Capital - Crunchbase" }, { url: "https://www.linkedin.com/company/lux-capital", title: "Lux Capital" },
      { url: "https://www.luxcapital.com/", title: "Lux Capital | Science-driven venture" }, { url: "https://techcrunch.com/lux-capital", title: "Lux Capital raises" },
    ]);
    expect(r.map((c) => c.url)).toEqual(["https://www.luxcapital.com"]);
  });
  it("a result without the name in its domain or title is not a candidate; the same domain is once", () => {
    const r = rankSites("Cyberstarts", [{ url: "https://random-blog.example/post", title: "Best funds of 2026" }, { url: "https://www.cyberstarts.com/", title: "Cyberstarts" }, { url: "https://cyberstarts.com/team", title: "Team — Cyberstarts" }]);
    expect(r).toHaveLength(1); expect(r[0].url).toBe("https://www.cyberstarts.com");
  });
  it("the domain that IS the name beats a domain that only contains a piece of it", () => {
    const r = rankSites("Z47", [{ url: "https://z47-news.example/x", title: "Z47 news" }, { url: "https://z47.com/", title: "Z47" }]);
    expect(r[0].url).toBe("https://z47.com");
  });
  it("the data sources we do not use are never a site", () => { expect(isFundSiteCandidate("https://pitchbook.com/profiles/x")).toBe(false); expect(isFundSiteCandidate("https://thrivecap.com")).toBe(true); });
});
