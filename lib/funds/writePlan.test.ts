import { describe, it, expect } from "vitest";
import { mergeLayers, planFirm, planAll, splitIds, legacyIdsByDomain, type Row } from "./writePlan.ts";

const r = (o: Partial<Row>): Row => ({ id: "x", firm: "T Capital", field: "", status: "accepted", value: "", reason: "", source_url: "https://t.vc/about", source_type: "company_site", quote: "q", quote_original: "q", quote_translated: "", role_class: "", extra: "", ...o });
const info = { name: "T Capital", website: "https://t.vc", type: "vc", legacy_ids: ["id1"] };

describe("mergeLayers", () => {
  it("lists (people, offices, portfolio) are united over the layers; single values are the last layer's", () => {
    const m = mergeLayers([
      { label: "full", rows: [r({ field: "partner", value: "A One — Partner", extra: "seniority=senior_investor" }), r({ field: "stages", value: "Seed" })] },
      { label: "people2", rows: [r({ field: "partner", value: "B Two — Partner", extra: "seniority=senior_investor" }), r({ field: "partner", value: "C Three — Partner", extra: "seniority=senior_investor" }), r({ field: "stages", value: "Seed | Series A" })] },
      { label: "offices", rows: [r({ field: "office", value: "London, United Kingdom" })] },
    ]).get("T Capital")!;
    expect(m.rows.filter((x) => x.field === "partner").map((x) => x.value).sort()).toEqual(["A One — Partner", "B Two — Partner", "C Three — Partner"]);
    expect(m.rows.find((x) => x.field === "stages")?.value).toBe("Seed | Series A"); expect(m.from).toMatchObject({ people: "full+people2", identity: "full+people2", offices: "offices" });
  });
  it("the same person twice is once; a later row that knows less (no role) does not replace one that knows more", () => {
    const m = mergeLayers([
      { label: "a", rows: [r({ field: "partner", value: "Jane Smith — General Partner", extra: "seniority=senior_investor" })] },
      { label: "b", rows: [r({ field: "partner", value: "jane  smith — ", extra: "seniority=unknown" })] },
    ]).get("T Capital")!;
    expect(m.rows).toHaveLength(1); expect(m.rows[0].value).toBe("Jane Smith — General Partner");
  });
  it("a later row with a role replaces an earlier unknown one", () => {
    const m = mergeLayers([{ label: "a", rows: [r({ field: "partner", value: "Jane Smith — ", extra: "seniority=unknown" })] }, { label: "b", rows: [r({ field: "partner", value: "Jane Smith — Partner", extra: "seniority=senior_investor" })] }]).get("T Capital")!;
    expect(m.rows[0].value).toBe("Jane Smith — Partner");
  });
  it("rejected and computed rows are never taken", () => {
    expect(mergeLayers([{ label: "a", rows: [r({ field: "stages", value: "Seed", status: "rejected" }), r({ field: "description", value: "x", status: "computed" })] }]).size).toBe(0);
  });
});

describe("planFirm", () => {
  const merged = mergeLayers([{ label: "L", rows: [
    r({ field: "headquarters", value: "London, United Kingdom", extra: "city=London; country=United Kingdom; basis=stated" }),
    r({ field: "office", value: "Paris, France", extra: "city=Paris; country=France; country_basis=given_by_model_not_in_quote" }),
    r({ field: "founded_year", value: "2010" }), r({ field: "stages", value: "Seed | Series A" }), r({ field: "geographies", value: "Europe" }),
    r({ field: "aum", value: "over $1B", extra: "as_of=" }), r({ field: "investor_type", value: "pe" }),
    r({ field: "thesis_point", value: "Backs founders early.", quote: "We back founders early." }), r({ field: "thesis_point", value: "Works hands-on.", quote: "We work with you." }),
    r({ field: "partner", value: "Jane Smith — General Partner", role_class: "partner", extra: "seniority=senior_investor" }),
    r({ field: "partner", value: "Bob Lee — ", role_class: "unknown", extra: "seniority=unknown" }),
    r({ field: "portfolio", value: "Acme", extra: "status=listed_in_portfolio; section=unspecified" }), r({ field: "portfolio", value: "Beta", extra: "status=active; section=portfolio" }),
  ] }]).get("T Capital");
  const p = planFirm(info, merged);
  it("columns come from the accepted rows; Aviv's type is kept", () => {
    expect(p.columns).toMatchObject({ hq_city: "London", hq_country: "United Kingdom", founded_year: 2010, stages: ["Seed", "Series A"], geographies: ["Europe"], aum_text: "over $1B" });
    expect(p.investor_type).toBe("vc"); expect(p.gaps.join(" ")).toContain("Aviv's is kept"); expect(p.gaps.join(" ")).toContain("aum without a source date");
    expect(p.columns.offices).toEqual([{ city: "Paris", country: "France", country_basis: "given_by_model_not_in_quote" }]);
  });
  it("thesis is the points, each with its own quote in the provenance", () => {
    expect(p.columns.thesis).toBe("Backs founders early.\nWorks hands-on."); expect(p.prov.filter((x) => x.field === "firm.thesis_point").map((x) => x.evidence_quote)).toEqual(["We back founders early.", "We work with you."]);
  });
  it("the description is computed, listed with its inputs and has no quote of its own", () => {
    expect(p.computed.description).toBe("T Capital is a venture capital firm headquartered in London, United Kingdom investing at the Seed and Series A stages across Europe. Founded in 2010.");
    const d = p.prov.find((x) => x.field === "firm.description")!; expect(d.evidence_quote).toBeNull(); expect(d.layer).toBe("computed");
  });
  it("people carry their seniority and their quote; the count is computed; the portfolio is one listed row", () => {
    expect(p.people.map((x) => [x.full_name, x.seniority])).toEqual([["Jane Smith", "senior_investor"], ["Bob Lee", "unknown"]]);
    expect(p.computed.senior_investors).toBe("unknown");                                              // 1 of 2 unknown = 50%
    expect(p.people[0].prov.evidence_quote).toBe("q");
    expect((p.prov.find((x) => x.field === "firm.portfolio_listed")!.value as unknown[]).length).toBe(2);
  });
  it("a firm with nothing gets no columns and the gaps say so", () => {
    const e = planFirm(info, undefined); expect(Object.keys(e.columns)).toHaveLength(0); expect(e.gaps).toContain("no people found");
  });
});

describe("planAll", () => { it("counts what would be written", () => { const { totals } = planAll([info], [{ label: "L", rows: [r({ field: "stages", value: "Seed" })] }]); expect(totals.firms).toBe(1); expect(totals.descriptions).toBe(1); }); });

describe("splitIds", () => {
  it("two list records joined by | are two ids; a malformed or repeated one is dropped", () => {
    expect(splitIds("4cc84ddf-68c2-44fa-9243-78ca9256f39d | d4c39631-9b5a-41f0-b243-98637288d7e3")).toEqual(["4cc84ddf-68c2-44fa-9243-78ca9256f39d", "d4c39631-9b5a-41f0-b243-98637288d7e3"]);
    expect(splitIds("4cc84ddf-68c2-44fa-9243-78ca9256f39d|4CC84DDF-68C2-44FA-9243-78CA9256F39D|not-a-uuid|")).toEqual(["4cc84ddf-68c2-44fa-9243-78ca9256f39d"]);
    expect(splitIds("")).toEqual([]);
  });
});

describe("a country-level office in the plan", () => {
  it("has a country and no city", () => {
    const p = planFirm(info, mergeLayers([{ label: "L", rows: [r({ field: "office", value: "India", extra: "city=; country=India; level=country" }), r({ field: "office", value: "London, United Kingdom", extra: "city=London; country=United Kingdom" })] }]).get("T Capital"));
    expect(p.columns.offices).toEqual([{ country: "India", level: "country" }, { city: "London", country: "United Kingdom" }]);
  });
});

describe("headquarters from 'based in X and Y'; stages from several quotes", () => {
  it("the offices the quote itself calls the base are the headquarters; every stage row is in the stages", () => {
    const p = planFirm(info, mergeLayers([{ label: "L", rows: [
      r({ field: "office", value: "New York City, United States", extra: "city=New York City; country=United States; labeled_hq=yes", quote: "Lux is based in New York City and Silicon Valley" }),
      r({ field: "office", value: "Silicon Valley, United States", extra: "city=Silicon Valley; country=United States; labeled_hq=yes", quote: "Lux is based in New York City and Silicon Valley" }),
      r({ field: "stages", value: "Seed | Series A" }), r({ field: "stages", value: "Growth", quote: "and growth" }),
    ] }]).get("T Capital"));
    expect(p.columns).toMatchObject({ hq_city: "New York City and Silicon Valley", hq_country: "United States", stages: ["Seed", "Series A", "Growth"] });
    expect(p.computed.description).toBe("T Capital is a venture capital firm headquartered in New York City and Silicon Valley, United States investing at the Seed, Series A and Growth stages.");
    expect(p.prov.filter((x) => x.field === "firm.stages")).toHaveLength(2);
  });
});

describe("owner review of ident2: one spelling of a country, 'based in A and B', a predecessor's year", () => {
  it("a headquarters quote with two places gives both; the country is one spelling", () => {
    const p = planFirm(info, mergeLayers([{ label: "L", rows: [
      r({ field: "headquarters", value: "New York City, USA", extra: "city=New York City; country=USA; basis=stated", quote: "Lux Capital is a venture capital firm based in New York City and Silicon Valley with $7 billion AUM" }),
      r({ field: "office", value: "US", extra: "city=; country=US; level=country" }), r({ field: "office", value: "UAE", extra: "city=; country=UAE; level=country" }),
    ] }]).get("T Capital"));
    expect(p.columns).toMatchObject({ hq_city: "New York City and Silicon Valley", hq_country: "United States" });
    expect(p.columns.offices).toEqual([{ country: "United States", level: "country" }, { country: "United Arab Emirates", level: "country" }]);
  });
});

describe("legacyIdsByDomain", () => {
  it("a written firm gets the id(s) of the old records with its domain (two records of one domain = two ids); a firm with none is left as it is", () => {
    const a = planFirm({ name: "General Catalyst", website: "https://generalcatalyst.com", type: "vc", legacy_ids: [] }, undefined), b = planFirm({ name: "Other", website: "https://other.vc", type: "vc", legacy_ids: [] }, undefined);
    const out = legacyIdsByDomain([a, b], [{ id: "g1", website: "https://www.generalcatalyst.com/" }, { id: "g2", website: "generalcatalyst.com" }, { id: "x", website: "https://unrelated.com" }]);
    expect(out[0].legacy_investor_ids.sort()).toEqual(["g1", "g2"]); expect(out[1].legacy_investor_ids).toEqual([]);
  });
});
