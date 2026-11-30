import { describe, it, expect } from "vitest";
import { normCountry, basedInPlaces } from "./country.ts";

describe("normCountry", () => { it("one spelling", () => { expect(normCountry("USA")).toBe("United States"); expect(normCountry("US")).toBe("United States"); expect(normCountry("UAE")).toBe("United Arab Emirates"); expect(normCountry("India")).toBe("India"); expect(normCountry("Israel")).toBe("Israel"); }); });
describe("basedInPlaces", () => {
  it.each([
    ["Lux Capital is a venture capital firm based in New York City and Silicon Valley with $7 billion AUM, investing in emerging science", ["New York City", "Silicon Valley"]],
    ["Theory Ventures is an early-stage venture capital firm based in San Francisco, CA.", ["San Francisco, CA"]],
    ["headquartered in London.", ["London"]], ["We are not based anywhere", []],
  ])("%s", (q, want) => expect(basedInPlaces(q as string)).toEqual(want));
});
