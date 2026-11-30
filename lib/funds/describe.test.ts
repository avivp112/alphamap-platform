import { describe, it, expect } from "vitest";
import { describeFirm } from "./describe.ts";

describe("describeFirm: one structure for every firm", () => {
  it("builds the full sentence from verified facts", () => {
    expect(describeFirm({ name: "Peak XV Partners", type: "vc", headquarters: "Singapore, Singapore", stages: ["Seed", "Growth"], sectors: ["Consumer", "Enterprise"], geographies: ["India", "APAC", "United States"], founded_year: 2006 })?.text)
      .toBe("Peak XV Partners is a venture capital firm headquartered in Singapore, Singapore investing at the Seed and Growth stages in Consumer and Enterprise across India, APAC and United States. Founded in 2006.");
  });
  it("leaves out what is not stated, in the same order", () => {
    expect(describeFirm({ name: "Hetz Ventures", type: "vc", stages: ["Seed"], sectors: ["AI infrastructure", "cyber"] })?.text).toBe("Hetz Ventures is a venture capital firm investing at the Seed stage in AI infrastructure and cyber.");
    expect(describeFirm({ name: "Z47", type: "vc", geographies: ["India"] })?.text).toBe("Z47 is a venture capital firm investing across India.");
  });
  it("no description without the kind of firm, or without a stage, sector or geography", () => {
    expect(describeFirm({ name: "A", stages: ["Seed"] })).toBeNull();
    expect(describeFirm({ name: "A", type: "vc", founded_year: 2010 })).toBeNull();
    expect(describeFirm({ name: "A", type: "unknown_kind", stages: ["Seed"] })).toBeNull();
  });
  it("a / an, other kinds of firm, and a long list is cut honestly", () => {
    expect(describeFirm({ name: "YC", type: "accelerator", stages: ["Seed"] })?.text).toBe("YC is an accelerator investing at the Seed stage.");
    expect(describeFirm({ name: "X", type: "pe", sectors: ["a", "b", "c", "d", "e", "f", "g"] })?.text).toBe("X is a private equity firm investing in a, b, c, d, e, f and more.");
  });
  it("lists the fields it was built from (it is a computed value)", () => {
    expect(describeFirm({ name: "A", type: "vc", stages: ["Seed"], founded_year: 2015 })?.inputs).toEqual(["type", "stages", "founded_year"]);
  });
  it("every input carries the id of the row that holds its source and quote", () => {
    expect(describeFirm({ name: "A", type: "vc", stages: ["Seed"], geographies: ["India"], refs: { type: "aviv_list", stages: "f1.2.3", geographies: "f1.2.4" } })?.inputs).toEqual(["type@aviv_list", "stages@f1.2.3", "geographies@f1.2.4"]);
  });
  it("a fragment is not a sector; 'Global' is not a place in a list", () => {
    expect(describeFirm({ name: "Mantis VC", type: "vc", stages: ["Seed"], sectors: ["technology-enabled", "technology"] })?.text).toBe("Mantis VC is a venture capital firm investing at the Seed stage.");
    expect(describeFirm({ name: "P", type: "vc", geographies: ["India", "APAC", "Global"] })?.text).toBe("P is a venture capital firm investing across India and APAC.");
    expect(describeFirm({ name: "G", type: "vc", geographies: ["Global"] })?.text).toBe("G is a venture capital firm investing globally.");
  });
  it("a stated headquarters with the kind of firm is a description of its own", () => {
    expect(describeFirm({ name: "Lux Capital", type: "vc", headquarters: "New York City and Silicon Valley, United States" })?.text).toBe("Lux Capital is a venture capital firm headquartered in New York City and Silicon Valley, United States.");
  });
  it("an early-stage firm with no named stage says so; a growth firm is a growth investment firm", () => {
    expect(describeFirm({ name: "Z47", type: "vc", stage_band: "early", geographies: ["India"] })?.text).toBe("Z47 is a venture capital firm investing at the early stage across India.");
    expect(describeFirm({ name: "WHP", type: "growth", stages: ["Series A", "Growth"] })?.text).toBe("WHP is a growth investment firm investing at the Series A and Growth stages.");
  });
});
