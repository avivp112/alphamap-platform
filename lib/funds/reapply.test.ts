import { describe, it, expect } from "vitest";
import { reapplyRules, type Row } from "./reapply.ts";

const row = (o: Partial<Row>): Row => ({ id: "f1.1.1", firm: "T Capital", field: "", status: "accepted", value: "", reason: "", source_url: "", source_type: "", quote: "", quote_original: "", quote_translated: "", role_class: "", extra: "", ...o });
describe("reapplyRules", () => {
  it("the site's words become internal; a contact link is dropped; an address HQ becomes an office; a stated HQ stays", () => {
    const { rows, changes } = reapplyRules([
      row({ id: "a", field: "description", quote: "We lead or co-lead more than 83% of our investments." }),
      row({ id: "b", field: "thesis", quote: "We back founders." }),
      row({ id: "c", field: "contact_page", value: "https://t.vc/contact", quote: "Contact" }),
      row({ id: "d", field: "headquarters", value: "Stamford, United States", quote: "700 Fairfield Avenue, Stamford, CT" }),
      row({ id: "e", field: "headquarters", value: "London, United Kingdom", quote: "T is headquartered in London, United Kingdom." }),
    ]);
    const by = (id: string) => rows.find((r) => r.id === id)!;
    expect(by("a").field).toBe("self_description"); expect(by("b").field).toBe("self_thesis"); expect(by("c").status).toBe("rejected");
    expect(by("d").field).toBe("office"); expect(by("e").field).toBe("headquarters"); expect(changes).toHaveLength(4);
  });
  it("the senior count is a number up to 30% unknown, 'unknown' above it or with nobody found", () => {
    const p = (id: string, title: string, sen: string) => row({ id, field: "partner", value: `Jane ${id} — ${title}`, extra: `seniority=${sen}` });
    const cnt = (rows: Row[]) => reapplyRules(rows).rows.find((r) => r.field === "senior_investors")?.value;
    expect(cnt([p("1", "Partner", "senior_investor"), p("2", "Partner", "senior_investor"), p("3", "Associate", "other"), p("4", "", "unknown")])).toBe("2");   // 25% unknown
    expect(cnt([p("1", "Partner", "senior_investor"), p("2", "", "unknown"), p("3", "", "unknown"), p("4", "Associate", "other")])).toBe("unknown");              // 50% unknown
    expect(cnt([row({ id: "x", field: "description", quote: "T is a venture capital firm." })])).toBe("unknown");                                                    // nobody found
  });
});

describe("the platform's own description", () => {
  it("is built from the accepted fields in one structure, with Aviv's kind of firm preferred", () => {
    const { rows } = reapplyRules([
      row({ id: "a", field: "stages", value: "Seed | Series A", quote: "We invest at Seed and Series A" }), row({ id: "b", field: "geographies", value: "India", quote: "We invest across India" }), row({ id: "c", field: "founded_year", value: "2010", quote: "q" }),
      row({ id: "d", firm: "Other", field: "stages", value: "Seed", quote: "We invest at Seed" }),
    ], new Map([["t capital", "vc"]]));
    expect(rows.find((r) => r.firm === "T Capital" && r.field === "description")?.value).toBe("T Capital is a venture capital firm investing at the Seed and Series A stages across India. Founded in 2010.");
    expect(rows.some((r) => r.firm === "Other" && r.field === "description")).toBe(false);            // no kind of firm: no description
  });
});

describe("thesis points from a news or portfolio page", () => {
  it("a quote about another company on a news page is rejected on replay; one opening with the firm's name stays", () => {
    const { rows } = reapplyRules([
      row({ id: "a", firm: "Canaan Partners", field: "thesis_point", value: "Looks for practical teams.", quote: "What stood out to us was how practically the team was thinking", source_url: "https://www.canaan.com/news/the-quantum-race-is-not-about-qubit-count" }),
      row({ id: "b", firm: "Hetz Ventures", field: "thesis_point", value: "Specialist fund.", quote: "Hetz is a specialist fund investing in data", source_url: "https://www.hetz.vc/our-portfolio" }),
    ]);
    expect(rows.find((r) => r.id === "a")?.status).toBe("rejected"); expect(rows.find((r) => r.id === "b")?.status).toBe("accepted");
  });
});

describe("offices that name a country", () => {
  it("'US, US' becomes the country-level office 'US'; a real city is untouched", () => {
    const { rows } = reapplyRules([row({ id: "a", field: "office", value: "US, US", extra: "city=US; country=US" }), row({ id: "b", field: "office", value: "London, United Kingdom", extra: "city=London; country=United Kingdom" })]);
    expect(rows.find((r) => r.id === "a")).toMatchObject({ value: "US" }); expect(rows.find((r) => r.id === "a")!.extra).toContain("level=country"); expect(rows.find((r) => r.id === "b")!.value).toBe("London, United Kingdom");
  });
});

describe("stages on replay", () => {
  it("an invitation 'at any stage' is not the firm's stages; a range is re-read", () => {
    const { rows } = reapplyRules([
      row({ id: "a", firm: "Z47", field: "stages", value: "Seed | Series A | Series B | Series C+ | Growth", quote: "We welcome conversations with founders who share our commitment to building solutions for India at any stage." }),
      row({ id: "b", firm: "Z47", field: "stages", value: "Seed", quote: "We enter early stage partnerships (typically Seed to Series B) with a focus on FinTech." }),
    ]);
    expect(rows.find((r) => r.id === "a")?.status).toBe("rejected"); expect(rows.find((r) => r.id === "b")?.value).toBe("Seed | Series A | Series B");
  });
});

describe("facts a thesis quote says in passing, on a report made before the rule", () => {
  it("a check size and the places the founders come from are read from the thesis quotes", () => {
    const { rows } = reapplyRules([
      row({ id: "a", firm: "Oak HC/FT", field: "thesis_point", value: "Checks of $1M to $100M.", quote: "We write checks ranging from $1M to $100M, from seed to growth.", source_url: "https://www.oakhcft.com/about" }),
      row({ id: "b", firm: "Red Dot", field: "thesis_point", value: "Backs Israeli founders.", quote: "Red Dot backs exceptional Israeli founders building global tech companies", source_url: "https://red-dot.capital" }),
    ]);
    expect(rows.find((r) => r.firm === "Oak HC/FT" && r.field === "check_size")?.value).toBe("$1M to $100M");
    expect(rows.find((r) => r.firm === "Red Dot" && r.field === "geographies")?.value).toBe("Israel");
    expect(rows.find((r) => r.firm === "Oak HC/FT" && r.field === "stages")?.value).toBe("Seed | Series A | Series B | Series C+ | Growth");
  });
});

describe("tier-3 review on replay", () => {
  it("AUM must say AUM; a testimonial is not policy; 'teams in' is not where it invests", () => {
    const { rows } = reapplyRules([
      row({ id: "a", field: "aum", value: "$900M Fund VIII", quote: "We are based in the Bay Area, investing out of our $900M Fund VIII." }),
      row({ id: "b", field: "aum", value: "$688m", quote: "Total AUM [$688m]" }),
      row({ id: "c", field: "aum", value: "over $18 billion", quote: "Norwest is managing over $18 billion in capital and investing out of one global fund" }),
      row({ id: "d", field: "aum", value: "$1.2B", quote: "$1.2B" }),
      row({ id: "e", field: "stages", value: "Series A | Series B", quote: "Their partnership helped accelerate our path from Series A to IPO](https://www.emcap.com/portfolio/doximity)", source_url: "https://www.emcap.com" }),
      row({ id: "f", field: "geographies", value: "US | India | Israel", quote: "With teams in the US, India, and Israel, Norwest's global presence is a value add to help source, recruit and build" }),
      row({ id: "g", field: "geographies", value: "Israel", quote: "Iron Nation backs Israeli scale-ready startups" }),
    ]);
    const by = (id: string) => rows.find((r) => r.id === id)!.status;
    expect([by("a"), by("b"), by("c"), by("d"), by("e"), by("f"), by("g")]).toEqual(["rejected", "accepted", "accepted", "rejected", "rejected", "rejected", "accepted"]);
  });
});
