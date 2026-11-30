import { describe, it, expect } from "vitest";
import { stagesFromQuote } from "./stages.ts";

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
  it("a comma list is a list, not a range", () => expect(stagesFromQuote("Seed, Series B")).toEqual(["Seed", "Series B"]));
});
