import { describe, it, expect } from "vitest";
import { parseOwnerFacts } from "./ownerFacts.ts";

const f = (o: Record<string, string>) => ({ firm: "Battery Ventures", field: "stages", value: "Seed | Series A", source_url: "https://example.com/pr", source_type: "", quote: "all stages, ranging from seed and early to growth and buyout", note: "", ...o });
describe("parseOwnerFacts", () => {
  it("a row with the page and the sentence becomes an accepted row", () => {
    const { rows, refused } = parseOwnerFacts([f({})]); expect(refused).toEqual([]);
    expect(rows[0]).toMatchObject({ firm: "Battery Ventures", field: "stages", status: "accepted", value: "Seed | Series A", source_type: "press_release", source_url: "https://example.com/pr" });
  });
  it("a row without an address or a sentence is refused, never stored", () => {
    const { rows, refused } = parseOwnerFacts([f({ source_url: "" }), f({ quote: "" }), f({ field: "colour" }), f({ value: "" })]);
    expect(rows).toEqual([]); expect(refused.map((r) => r.why.split(" ")[0])).toEqual(["source_url", "quote", "field", "firm,"]);
  });
  it("a person gets the seniority of the title; an empty line is ignored", () => {
    const { rows } = parseOwnerFacts([f({ field: "partner", value: "Jane Smith — General Partner" }), f({ field: "partner", value: "Bob Lee — Partner, Portfolio Success" }), { firm: "", field: "", value: "", source_url: "", source_type: "", quote: "", note: "" }]);
    expect(rows.map((r) => [r.value, r.extra])).toEqual([["Jane Smith — General Partner", "seniority=senior_investor"], ["Bob Lee — Partner, Portfolio Success", "seniority=other"]]);
  });
});
