import { describe, expect, it } from "vitest";
import { firstName, greetingKey, noticedItems, thesisPrompts } from "./kera";

describe("kera helpers", () => {
  it("picks the greeting by hour", () => {
    expect(greetingKey(6)).toBe("greetMorning");
    expect(greetingKey(12)).toBe("greetAfternoon");
    expect(greetingKey(17)).toBe("greetAfternoon");
    expect(greetingKey(18)).toBe("greetEvening");
  });
  it("uses the first name only when there is one", () => {
    expect(firstName("Aviv Perez")).toBe("Aviv");
    expect(firstName("  ")).toBeNull();
    expect(firstName(null)).toBeNull();
  });
  it("builds starter questions only from complete parts", () => {
    expect(thesisPrompts(null)).toEqual([]);
    expect(thesisPrompts({ stages: ["Seed"], sectors: ["Fintech"], geographies: ["Israel"] }).map((p) => p.key)).toEqual(["thesisCompanies", "thesisFunds"]);
    expect(thesisPrompts({ stages: ["Seed"], sectors: [], geographies: ["Israel"] }).map((p) => p.key)).toEqual(["thesisFunds"]);
    expect(thesisPrompts({ stages: [], sectors: ["AI"], geographies: [] })).toEqual([]);
  });
  it("lists unread first, then newest", () => {
    const rows = [
      { id: 1, read_at: "x", created_at: "2026-11-20" },
      { id: 2, read_at: null, created_at: "2026-11-18" },
      { id: 3, read_at: null, created_at: "2026-11-19" },
      { id: 4, read_at: "x", created_at: "2026-11-21" },
    ];
    expect(noticedItems(rows, 3).map((r) => r.id)).toEqual([3, 2, 4]);
  });
});
