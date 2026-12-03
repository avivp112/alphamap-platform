import { describe, it, expect } from "vitest";
import { planLegacyImport } from "./legacyImport.ts";

const L = (id: string, name: string, website: string | null, firm_type?: string) => ({ id, name, website, firm_type });
describe("planLegacyImport", () => {
  const existing = [{ id: "f1", name: "Bessemer Venture Partners", website: "https://www.bvp.com", legacy_investor_ids: ["b1"] }, { id: "f2", name: "Lux Capital", website: "https://www.luxcapital.com", legacy_investor_ids: [] }];
  it("a record already linked is skipped; one with the domain of a firm is linked, not duplicated; a new one is created", () => {
    const p = planLegacyImport([L("b1", "Bessember Venture Partners", "https://www.bvp.com"), L("l1", "Lux", "https://luxcapital.com"), L("n1", "New Fund", "https://newfund.vc", "growth")], existing);
    expect(p.skipped.map((s) => s.id)).toEqual(["b1"]); expect(p.link).toEqual([{ firm_id: "f2", firm_name: "Lux Capital", add_ids: ["l1"], basis: "domain" }]);
    expect(p.create).toEqual([expect.objectContaining({ name: "New Fund", legacy_investor_ids: ["n1"], investor_type: "growth", website: "https://newfund.vc" })]);
  });
  it("two records of one domain are one firm with two ids (Headline Asia + Israel)", () => {
    const p = planLegacyImport([L("h1", "Headline Asia", "https://headline.com"), L("h2", "Headline Israel", "https://www.headline.com")], []);
    expect(p.create).toHaveLength(1); expect(p.create[0].legacy_investor_ids.sort()).toEqual(["h1", "h2"]); expect(p.groups).toHaveLength(1); expect(p.create[0].note).toContain("one domain");
  });
  it("a record with no website is matched by its name; with neither a name nor a match it is created or skipped", () => {
    const p = planLegacyImport([L("x1", "lux capital", null), L("x2", "", null), L("x3", "Solo Ventures", null)], existing);
    expect(p.link.map((l) => [l.firm_id, l.basis])).toEqual([["f2", "name"]]); expect(p.skipped.map((s) => s.reason)).toContain("no name"); expect(p.create.map((c) => c.name)).toEqual(["Solo Ventures"]);
  });
  it("the old description, headquarters and fund size are not part of what is created", () => {
    const p = planLegacyImport([{ ...L("z1", "Zed", "https://zed.vc"), description: "old text", headquarters: "Nowhere" } as never], []);
    expect(Object.keys(p.create[0]).sort()).toEqual(["investor_type", "legacy_investor_ids", "merged_names", "name", "note", "website"]);
  });
  it("a record kept apart is its own firm with no website; a name that is not an institution is skipped", () => {
    const p = planLegacyImport([L("t1", "Target Global", "https://www.targetglobal.vc"), L("t2", "Target Ventures (Stuttgart)", "https://www.targetglobal.vc"), L("c1", "Capital", "https://capital.example")], [], { keepSeparate: ["Target Ventures (Stuttgart)"], notInstitutions: ["Capital"] });
    expect(p.create.map((c) => [c.name, c.website])).toEqual([["Target Global", "https://www.targetglobal.vc"], ["Target Ventures (Stuttgart)", null]]); expect(p.skipped.map((s) => s.reason)[0]).toContain("not an institution");
  });
  it("a record held back as a candidate is neither created nor merged into the firm that shares its website", () => {
    const p = planLegacyImport([L("t1", "Target Global", "https://www.targetglobal.vc"), L("t2", "Target Ventures (Stuttgart)", "https://www.targetglobal.vc")], [], { holdBack: ["Target Ventures (Stuttgart)"] });
    expect(p.create.map((c) => [c.name, c.legacy_investor_ids])).toEqual([["Target Global", ["t1"]]]); expect(p.skipped).toEqual([expect.objectContaining({ id: "t2", reason: expect.stringContaining("candidate") })]);
  });
  it("list records of one stage-0 entity are ONE firm, even on different websites; an alias of a written firm is linked to it", () => {
    const p = planLegacyImport([L("s1", "Sequoia Capital India", "https://sequoiacap.in"), L("s2", "Sequoia India", "https://sequoia.in"), L("a1", "Accel", "https://www.accel.com"), L("a2", "Accel India", "https://accel.in"), L("a3", "Accel Leaders Fund", null)],
      [{ id: "f9", name: "Peak XV Partners", website: "https://www.peakxv.com", legacy_investor_ids: [] }],
      { entities: [{ canonical: "Peak XV Partners", aliases: ["Sequoia Capital India", "Sequoia India"] }, { canonical: "Accel", aliases: ["Accel India", "Accel Leaders Fund"] }] });
    expect(p.link).toEqual([{ firm_id: "f9", firm_name: "Peak XV Partners", add_ids: ["s1", "s2"], basis: "name" }]);
    expect(p.create.map((c) => [c.name, c.legacy_investor_ids.sort()])).toEqual([["Accel", ["a1", "a2", "a3"]]]);
  });
  it("an old record that is a firm of the enriched lists is not created again (it is planned)", () => {
    const p = planLegacyImport([L("g1", "General Catalyst Partners", "https://generalcatalyst.com"), L("n1", "New Fund", "https://newfund.vc")], [], { planned: [{ canonical: "General Catalyst", aliases: ["General Catalyst Partners"] }] });
    expect(p.create.map((c) => c.name)).toEqual(["New Fund"]); expect(p.skipped[0].reason).toContain("General Catalyst");
  });
  it("a name that differs only in generic words from a firm we have waits for a person; the owner can confirm it", () => {
    const base = [L("l1", "Lux Capital Partners", "https://luxpartners.example")], ex = [{ id: "f2", name: "Lux Capital", website: "https://luxcapital.com", legacy_investor_ids: [] }];
    const held = planLegacyImport(base, ex); expect(held.create).toEqual([]); expect(held.possibleDuplicates[0]).toMatchObject({ name: "Lux Capital Partners", of: "Lux Capital" });
    expect(planLegacyImport(base, ex, { createAnyway: ["Lux Capital Partners"] }).create.map((c) => c.name)).toEqual(["Lux Capital Partners"]);
  });
  it("two new firms that differ only in generic words: the first is created, the other waits", () => {
    const p = planLegacyImport([L("a", "Foo Ventures", "https://foo.vc"), L("b", "Foo Capital", "https://foocap.example")], []);
    expect(p.create.map((c) => c.name)).toEqual(["Foo Capital"]); expect(p.possibleDuplicates).toHaveLength(1);
  });
});
