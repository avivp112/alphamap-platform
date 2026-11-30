import { describe, it, expect } from "vitest";
import { kindOfPath, linksFromText, pickFirmLinks } from "./firmPages.ts";

describe("kindOfPath", () => {
  it.each([["https://x.com/", "home"], ["https://x.com/team", "team"], ["https://x.com/people", "team"], ["https://x.com/portfolio", "portfolio"], ["https://x.com/companies", "portfolio"], ["https://x.com/about-us", "about"], ["https://x.com/approach", "strategy"], ["https://x.com/news", "news"], ["https://x.com/funds", "funds"], ["https://x.com/contact", "contact"], ["https://x.com/careers", "other"]])("%s → %s", (u, k) => expect(kindOfPath(u)).toBe(k));
});
describe("links", () => {
  const home = "Welcome. [Team](/team) [Portfolio](https://www.acme.vc/portfolio) [LinkedIn](https://linkedin.com/company/acme) [Blog post](/news/2024/big-news) see also https://acme.vc/about";
  it("keeps same-domain links only", () => { const l = linksFromText(home, "https://www.acme.vc"); expect(l).toContain("https://www.acme.vc/team"); expect(l).toContain("https://www.acme.vc/portfolio"); expect(l).toContain("https://acme.vc/about"); expect(l.some((u) => u.includes("linkedin"))).toBe(false); });
  it("picks pages in the order the extraction needs (team, portfolio, about …)", () => expect(pickFirmLinks(home, "https://www.acme.vc").map(kindOfPath).slice(0, 3)).toEqual(["team", "portfolio", "about"]));
});

describe("small sites (Thrive's sitemap: /info, /incubations, /contact)", () => {
  it("classifies them", async () => {
    const { kindOfPath } = await import("./firmPages.ts");
    expect(kindOfPath("https://www.thrivecap.com/info")).toBe("about");
    expect(kindOfPath("https://www.thrivecap.com/incubations")).toBe("strategy");
    expect(kindOfPath("https://www.thrivecap.com/contact")).toBe("contact");
  });
});

describe("the section is the first part of the path; a file is not a page; a team page is read in full", () => {
  it("a news article with 'about' in its title is news", async () => {
    const { kindOfPath, linksFromText, promptCharsForKind } = await import("./firmPages.ts");
    expect(kindOfPath("https://www.canaan.com/news/the-quantum-race-is-not-about-qubit-count")).toBe("news");
    expect(kindOfPath("https://jumpcap.com/team-members/saaya-pal")).toBe("team"); expect(kindOfPath("https://x.com/portfolio/ramp")).toBe("portfolio"); expect(kindOfPath("https://x.com/about-us")).toBe("about");
    expect(kindOfPath("https://x.com/our-team")).toBe("team"); expect(kindOfPath("https://x.com/")).toBe("home");
    const l = linksFromText("[team](/images/team-qumra.jpg) [clip](/home-portfolio/loop.mp4) [t](/team)", "https://qumracapital.com");
    expect(l).toEqual(["https://qumracapital.com/team"]);
    expect(promptCharsForKind("team")).toBeGreaterThanOrEqual(30_000);
  });
});
