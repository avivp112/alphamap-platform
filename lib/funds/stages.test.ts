import { describe, it, expect } from "vitest";
import { stagesFromQuote, stageBandFromQuote, unknownRangeStart } from "./stages.ts";

describe("stagesFromQuote: ranges are ranges", () => {
  it.each([
    ["Our investments range from Series A through Pre-IPO", ["Series A", "Series B", "Series C+", "Growth"]],
    ["every stage from seed to IPO", ["Seed", "Series A", "Series B", "Series C+", "Growth"]],
    ["Seed. Venture. Growth. Beyond.", ["Seed", "Series A", "Series B", "Growth"]],
    ["Stages [Inception, Seed, Series A, Series B]", ["Pre-Seed", "Seed", "Series A", "Series B"]],
    ["invests in consumer and prosumer technology companies at every stage", ["Seed", "Series A", "Series B", "Series C+", "Growth"]],
    ["We are active partners at seed, Series A, and growth", ["Seed", "Series A", "Growth"]],
    ["Pre-seed – Series A", ["Pre-Seed", "Seed", "Series A"]],
    ["A solid foundation in the seed stage is critical for future success.", ["Seed"]],
  ])("%s", (q, want) => expect(stagesFromQuote(q as string)).toEqual(want));
  it("a word that is not a stage name is not read as one", () => { expect(stagesFromQuote("We back early-stage founders")).toEqual([]); expect(stagesFromQuote("We write early-stage $1–4M and $8–15M checks")).toEqual([]); });
  it("'inception' is Pre-Seed only in a list of stages, not in prose", () => { expect(stagesFromQuote("We partner with founders at the inception of their journey")).toEqual([]); expect(stagesFromQuote("Stages [Inception, Seed, Series A]")).toEqual(["Pre-Seed", "Seed", "Series A"]); });
  it("'any stage' in an invitation is not a statement of what the firm invests in", () => { expect(stagesFromQuote("We welcome conversations with founders who share our commitment to building breakthrough solutions for India at any stage.")).toEqual([]); expect(stagesFromQuote("We invest in consumer technology companies at every stage.")).toEqual(["Seed", "Series A", "Series B", "Series C+", "Growth"]); });
  it("a comma list is a list, not a range", () => expect(stagesFromQuote("Seed, Series B")).toEqual(["Seed", "Series B"]));
});

describe("stageBandFromQuote", () => {
  it("early-stage is a band, not a stage", () => { expect(stageBandFromQuote("our early-stage and founders focused strategy")).toBe("early"); expect(stageBandFromQuote("We write early stage checks")).toBe("early"); expect(stageBandFromQuote("seed and Series A")).toBeNull(); expect(stagesFromQuote("our early-stage strategy")).toEqual([]); });
});

describe("formation capital, first check, public markets; an unknown start of a range", () => {
  it("'from formation capital to Series A' is Pre-Seed, Seed and Series A", () => expect(stagesFromQuote("Our initial investments range from formation capital to Series A, and we support companies as they scale.")).toEqual(["Pre-Seed", "Seed", "Series A"]));
  it("'from first check through to public markets' is every stage", () => expect(stagesFromQuote("We back founders at every stage from first check through to public markets.")).toEqual(["Pre-Seed", "Seed", "Series A", "Series B", "Series C+", "Growth"]));
  it("an unknown start is reported, not cut", () => { expect(unknownRangeStart("investments from idea to Series A")).toBe("idea"); expect(unknownRangeStart("from formation capital to Series A")).toBeNull(); expect(unknownRangeStart("from seed to IPO")).toBeNull(); });
});

describe("'from inception to growth'", () => { it("is every stage; the start is a known word", () => { expect(stagesFromQuote("We invest from inception to growth")).toEqual(["Pre-Seed", "Seed", "Series A", "Series B", "Series C+", "Growth"]); expect(unknownRangeStart("We invest from inception to growth")).toBeNull(); }); });

describe("tier-3 review: 'Series A and B'; 'stages of growth' is not the Growth stage", () => {
  it("Series A and B / A, B and C are those stages", () => {
    expect(stagesFromQuote("Eighty percent of our investments are lead checks at Series A and B.")).toEqual(["Series A", "Series B"]);
    expect(stagesFromQuote("We lead rounds at Series A & B")).toEqual(["Series A", "Series B"]);
  });
  it("'all stages of growth' says nothing about the Growth stage", () => { expect(stagesFromQuote("businesses at all stages of growth")).toEqual([]); expect(stagesFromQuote("We invest in growth stage companies")).toEqual(["Growth"]); });
});
