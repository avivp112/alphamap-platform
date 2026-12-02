import { describe, it, expect } from "vitest";
import { existingChanges } from "./writeDiff";

describe("what a write changes in a value on file (owner, 2026-12-02)", () => {
  it("a column that is empty on file, or the same, is not a change", () => {
    expect(existingChanges({ city: null, description: "x", founded_year: 2019 }, { city: "Berlin", description: "x", founded_year: 2019 })).toEqual([]);
  });
  it("a scalar that differs is replaced", () => {
    expect(existingChanges({ employee_count: 40, growth_trend: "flat" }, { employee_count: 55 })).toEqual([{ column: "employee_count", kind: "replaced", old: 40, next: 55 }]);
  });
  it("people: a new founder is not a change; a link filled on an old one is 'filled'; a changed title is 'replaced'", () => {
    const row = { founders: [{ name: "Ann Lee", title: "CEO" }, { name: "Bo Chen", title: "Founder" }] };
    const patch = { founders: [{ name: "Ann Lee", title: "CEO", linkedin_url: "https://linkedin.com/in/ann" }, { name: "Bo Chen", title: "Co-founder" }, { name: "Cy Roe", title: "Co-founder" }] };
    expect(existingChanges(row, patch)).toEqual([
      { column: "founders", kind: "filled", entry: "Ann Lee", subfield: "linkedin_url", old: null, next: "https://linkedin.com/in/ann" },
      { column: "founders", kind: "replaced", entry: "Bo Chen", subfield: "title", old: "Founder", next: "Co-founder" },
    ]);
  });
  it("an entry on file that the patch does not carry is 'removed'", () => {
    expect(existingChanges({ founders: [{ name: "Ann Lee" }, { name: "Bo Chen" }] }, { founders: [{ name: "Ann Lee" }] })).toEqual([{ column: "founders", kind: "removed", entry: "Bo Chen", old: { name: "Bo Chen" }, next: null }]);
  });
  it("a list of news: the old items stay, the new one is an addition", () => {
    const old = [{ date: "2025-01-01", title: "a" }];
    expect(existingChanges({ news: old }, { news: [...old, { date: "2026-01-01", title: "b" }] })).toEqual([]);
  });
});
