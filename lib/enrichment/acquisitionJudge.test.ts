import { describe, it, expect, afterEach } from "vitest";
import { judgeClaim, heldBecause } from "./acquisitionJudge";

const own = "Fabrix.ai is an agentic AI operations platform. We help IT and cloud operations teams automate incident response with AI agents across observability data, tickets and infrastructure. Our customers run hybrid estates, and they use the platform to find the cause of an outage, to open and close tickets, to scale clusters and to keep the cost of their cloud under control. The product connects to the tools that the teams of the company already use, and it is built for the people who are on call at night. Read about the team, the pricing, the integrations and the security of the platform in the pages of this site. ";
const input = (url: string, extra: Partial<Parameters<typeof judgeClaim>[0]> = {}) => ({
  companyName: "Fabrix", website: "https://fabrix.ai", foundedYear: 2017,
  claim: { acquirer: "Acme", date: "2026-03-01", url, quote: "Acme acquires Fabrix (fabrix.ai)" },
  sources: [{ url: "https://fabrix.ai", source_type: "company_site", content: own }, { url, title: "Acme acquires Fabrix", content: "Acme acquires Fabrix (fabrix.ai), an agentic AI operations platform." }],
  news: [], ...extra,
});

describe("the same two rules on the road of the report and the road of the status (owner, 2026-12-02)", () => {
  afterEach(() => { delete process.env.ACQUISITION_RULES; });
  it("the second version: one outlet is held, a party's release is accepted; the first version: the outlet is held too, identity unverified passes", () => {
    expect(judgeClaim(input("https://techcrunch.com/x"))!.accepted).toBe(false);
    expect(judgeClaim(input("https://acme.com/press/fabrix"))!.accepted).toBe(true);
  });
  it("two independent outlets from the company's news agree: accepted", () => {
    const j = judgeClaim(input("https://techcrunch.com/x", { news: [{ title: "Acme acquires Fabrix", url: "https://www.reuters.com/y" }] }))!;
    expect(j.direction.verdict).toBe("independent_outlets");
    expect(j.accepted).toBe(true);
  });
  it("no rules: null", () => {
    process.env.ACQUISITION_RULES = "off";
    expect(judgeClaim(input("https://techcrunch.com/x"))).toBeNull();
  });
  it("what failed is said", () => {
    expect(heldBecause(judgeClaim(input("https://techcrunch.com/x"))!)).toMatch(/direction/);
    const mism = judgeClaim({ ...input("https://acme.com/press/fabrix"), claim: { acquirer: "Acme", date: "2014-01-01", url: "https://acme.com/press/fabrix", quote: "Acme acquires Fabrix" }, sources: [{ url: "https://acme.com/press/fabrix", title: "x", content: "Acme acquires Fabrix Systems" }] })!;
    expect(heldBecause(mism)).toMatch(/identity does not match/);
  });
});
