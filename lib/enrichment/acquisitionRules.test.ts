import { describe, it, expect } from "vitest";
import { judgeAcquisition, domainOf } from "./acquisitionRules";
import { acquirerIn } from "./acquisition";

const own = "Fabrix.ai is an agentic AI operations platform. We help IT and cloud operations teams automate incident response with AI agents across observability data, tickets and infrastructure. Our customers run hybrid estates, and they use the platform to find the cause of an outage, to open and close tickets, to scale clusters and to keep the cost of their cloud under control. The product connects to the tools that the teams of the company already use, and it is built for the people who are on call at night. Read about the team, the pricing, the integrations and the security of the platform in the pages of this site. ";
const base = { companyName: "Fabrix", companyWebsite: "https://fabrix.ai", foundedYear: 2017, acquirer: "Ericsson", ownSiteText: own };

describe("owner, 2026-12-02: a purchase is of the company at the domain, and told by a party", () => {
  it("domains", () => { expect(domainOf("https://www.fabrix.ai/about")).toBe("fabrix.ai"); expect(domainOf("https://shop.example.co.uk/x")).toBe("example.co.uk"); });
  it("Fabrix Systems (Ericsson, 2014) is not Fabrix.ai: dated before the founding year on file", () => {
    const j = judgeAcquisition({ ...base, date: "2014-05-12", url: "https://www.ericsson.com/en/press-releases/2014/5/ericsson-acquires-fabrix-systems", text: "Ericsson acquires Fabrix Systems, a provider of media storage." });
    expect(j.identity.verdict).toBe("mismatch");
    expect(j.accepted).toBe(false);
  });
  it("the page names the same brand at another domain: a mismatch", () => {
    const j = judgeAcquisition({ ...base, date: "2020-01-01", url: "https://www.prnewswire.com/x", text: "Acme buys Fabrix (fabrix.com), the video platform" });
    expect(j.identity).toMatchObject({ verdict: "mismatch" });
    expect(j.accepted).toBe(false);
  });
  it("the page names the company's domain: identity ok; from a wire: accepted", () => {
    const j = judgeAcquisition({ ...base, date: "2026-03-01", acquirer: "Acme", url: "https://www.prnewswire.com/news/acme-acquires-fabrix", text: "Acme today announced it will acquire Fabrix (fabrix.ai)." });
    expect(j.identity.verdict).toBe("ok");
    expect(j.direction.verdict).toBe("party_release");
    expect(j.accepted).toBe(true);
  });
  it("the words around the name share the company's own words: ok", () => {
    const j = judgeAcquisition({ ...base, date: "2026-03-01", acquirer: "Acme", url: "https://acme.com/news/fabrix", text: "Acme acquires Fabrix, an agentic AI operations platform that helps IT and cloud operations teams automate incident response with AI agents across observability data, tickets and infrastructure." });
    expect(j.identity.verdict).toBe("ok");
    expect(j.direction).toMatchObject({ verdict: "party_release" });
  });
  it("direction: an outlet's headline is not a party's release; the company's own site and the buyer's site are", () => {
    const t = { ...base, date: "2026-03-01", acquirer: "Acme", text: "Acme acquires Fabrix (fabrix.ai)" };
    expect(judgeAcquisition({ ...t, url: "https://techcrunch.com/2026/03/01/acme-acquires-fabrix" }).direction.verdict).toBe("not_party_release");
    expect(judgeAcquisition({ ...t, url: "https://techcrunch.com/x" }).accepted).toBe(false);
    expect(judgeAcquisition({ ...t, url: "https://fabrix.ai/blog/joining-acme" }).direction.verdict).toBe("party_release");
    expect(judgeAcquisition({ ...t, url: "https://acme.com/press/fabrix" }).direction.verdict).toBe("party_release");
    expect(judgeAcquisition({ ...t, url: "https://news.fabrix.ai/x" }).direction.verdict).toBe("party_release");
  });
  it("no verdict on identity is not a mismatch: unverified, and a party's release is accepted", () => {
    const j = judgeAcquisition({ ...base, ownSiteText: "", date: "2026-03-01", acquirer: "Acme", url: "https://www.businesswire.com/x", text: "Acme acquires Fabrix" });
    expect(j.identity.verdict).toBe("unverified");
    expect(j.accepted).toBe(true);
  });
});

describe("the buyer's name with a lower-case first letter (owner, 2026-12-02: BridgeFT, bought by iAltA Holdings)", () => {
  it("is kept whole", () => {
    expect(acquirerIn("iAltA Holdings Acquires BridgeFT Wealth Tech Firm", "BridgeFT")?.acquirer).toMatch(/^iAltA Holdings/);
    expect(acquirerIn("eBay acquires Acme", "Acme")?.acquirer).toBe("eBay");
  });
});
