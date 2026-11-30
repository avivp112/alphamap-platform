import { describe, it, expect } from "vitest";
import { checkSizeFromQuote, geographiesFromQuote } from "./quoteFacts.ts";

describe("checkSizeFromQuote", () => {
  it.each([
    ["Checks ranging from $1M to $100M — from seed to growth.", "$1M to $100M"], ["typically writing initial checks of $1M-$10M at Seed and Series A", "$1M-$10M"],
    ["with first checks in the $10-20M range", "$10-20M"], ["We invest $1-40m in software companies", null], ["Our checks are large", null],
  ])("%s", (q, want) => expect(checkSizeFromQuote(q as string)).toBe(want));
});
describe("geographiesFromQuote", () => {
  it.each([
    ["supporting North American and European companies with global ambition, from pre-seed to pre-IPO", ["North America", "Europe"]], ["Red Dot backs exceptional Israeli founders building the next generation of global tech companies", ["Israel"]],
    ["We back teams that are based in North America", []], ["an Israeli company raised a round", []], ["We invest in Indian and Southeast Asian startups", ["India", "Southeast Asia"]],
  ])("%s", (q, want) => expect(geographiesFromQuote(q as string)).toEqual(want));
});
