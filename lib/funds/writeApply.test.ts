import { describe, it, expect } from "vitest";
import { applyPlans, type FundsDb, type ProvRow } from "./writeApply.ts";
import { planFirm, mergeLayers, type Row } from "./writePlan.ts";

function memory(): FundsDb & { firms: Map<string, any>; people: Map<string, any>; prov: ProvRow[] } {
  const firms = new Map<string, any>(), people = new Map<string, any>(), prov: ProvRow[] = []; let n = 0;
  return { firms, people, prov,
    async findFirm(name, website) { const dom = (u?: string | null) => (u ?? "").toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, ""); return [...firms.values()].find((f) => f.name === name) ?? (website ? [...firms.values()].find((f) => dom(f.website) === dom(website)) : null) ?? null; },
    async insertFirm(row) { const f = { id: `f${++n}`, ...row }; firms.set(f.id, f); return f; },
    async updateFirm(id, cols) { Object.assign(firms.get(id), cols); },
    async upsertPerson(firmId, p) { const k = `${firmId}|${p.full_name}`; const ex = people.get(k) ?? { id: `p${++n}` }; people.set(k, Object.assign(ex, p)); return { id: ex.id }; },
    async currentProv(t, id, field) { return prov.filter((x) => x.entity_type === t && x.entity_id === id && x.field === field && x.valid_to === null); },
    async closeProv(ids, validTo) { for (const x of prov) if (x.id && ids.includes(x.id)) x.valid_to = validTo; },
    async insertProv(rows) { for (const r of rows) prov.push({ ...r, id: `v${++n}` }); },
  };
}
const r = (o: Partial<Row>): Row => ({ id: "x", firm: "T Capital", field: "", status: "accepted", value: "", reason: "", source_url: "https://t.vc/a", source_type: "company_site", quote: "q", quote_original: "q", quote_translated: "", role_class: "", extra: "", ...o });
const plan = (rows: Row[]) => planFirm({ name: "T Capital", website: "https://t.vc", type: "vc", legacy_ids: ["id1"] }, mergeLayers([{ label: "L", rows }]).get("T Capital"));

describe("applyPlans", () => {
  const rows = [r({ field: "stages", value: "Seed" }), r({ field: "partner", value: "Jane Smith — General Partner", role_class: "partner", extra: "seniority=senior_investor" }), r({ field: "thesis_point", value: "Backs founders early." })];
  it("creates the firm with Aviv's type, writes the columns, the person and the provenance", async () => {
    const db = memory(); const res = await applyPlans([plan(rows)], db, "2026-12-02");
    const f = [...db.firms.values()][0]; expect(f).toMatchObject({ name: "T Capital", investor_type: "vc", depth: "full", on_aviv_list: true, stages: ["Seed"], legacy_investor_ids: ["id1"] });
    expect(res).toMatchObject({ firms_created: 1, people: 1 }); expect(db.prov.some((p) => p.field === "firm.thesis_point" && p.evidence_quote === "q")).toBe(true);
  });
  it("running it twice writes no new provenance (idempotent)", async () => {
    const db = memory(); await applyPlans([plan(rows)], db, "2026-12-02"); const n = db.prov.length;
    const again = await applyPlans([plan(rows)], db, "2026-12-03"); expect(db.prov.length).toBe(n); expect(again.prov_inserted).toBe(0); expect(again.prov_closed).toBe(0);
  });
  it("a changed value closes the old row and adds the new one; nothing is deleted", async () => {
    const db = memory(); await applyPlans([plan(rows)], db, "2026-12-02");
    const changed = [r({ field: "stages", value: "Seed | Series A" }), rows[1], rows[2]];
    const res = await applyPlans([plan(changed)], db, "2026-12-09");
    const st = db.prov.filter((p) => p.field === "firm.stages"); expect(st).toHaveLength(2); expect(st.find((p) => p.valid_to)?.valid_to).toBe("2026-12-09"); expect(res.prov_closed).toBe(2);   // the stages, and the description built from them
    expect([...db.firms.values()][0].stages).toEqual(["Seed", "Series A"]);
  });
  it("never writes the type again after the firm exists, and a year-only as_of is not turned into a date", async () => {
    const db = memory(); await applyPlans([plan(rows)], db, "2026-12-02");
    const p2 = plan([...rows, r({ field: "aum", value: "$1B", extra: "as_of=2025" })]); await applyPlans([p2], db, "2026-12-03");
    const f = [...db.firms.values()][0]; expect(f.investor_type).toBe("vc"); expect(f.aum_as_of ?? null).toBeNull(); expect(f.aum_text).toBe("$1B");
  });
  it("adds the list records to a firm that already exists, never removes one", async () => {
    const db = memory(); await applyPlans([plan(rows)], db, "2026-12-02");             // created without a link
    const withLink = plan(rows); withLink.legacy_investor_ids = ["id1", "id2"];
    await applyPlans([withLink], db, "2026-12-03"); expect([...db.firms.values()][0].legacy_investor_ids).toEqual(["id1", "id2"]);
    const fewer = plan(rows); fewer.legacy_investor_ids = ["id2"]; await applyPlans([fewer], db, "2026-12-04"); expect([...db.firms.values()][0].legacy_investor_ids).toEqual(["id1", "id2"]);
  });
  it("a value that the approved reports no longer support is cleared, and its provenance closed (not deleted)", async () => {
    const db = memory(); const withYear = [...rows, r({ field: "founded_year", value: "2015" })];
    await applyPlans([plan(withYear)], db, "2026-12-02"); expect([...db.firms.values()][0].founded_year).toBe(2015);
    const res = await applyPlans([plan(rows)], db, "2026-12-09");                              // the year was rejected by a rule: not in the plan any more
    expect([...db.firms.values()][0].founded_year).toBeNull(); const y = db.prov.filter((p) => p.field === "firm.founded_year"); expect(y).toHaveLength(1); expect(y[0].valid_to).toBe("2026-12-09"); expect(res.prov_closed).toBeGreaterThan(0);
  });
  it("a firm with nothing in the plan is left as it is", async () => {
    const db = memory(); await applyPlans([plan(rows)], db, "2026-12-02");
    const empty = plan([]); await applyPlans([empty], db, "2026-12-09"); expect([...db.firms.values()][0].stages).toEqual(["Seed"]);
  });
  it("a firm brought in from the old list under another spelling of its name is found by its domain, not created twice", async () => {
    const db = memory(); await db.insertFirm({ name: "General Catalyst Partners", website: "https://www.generalcatalyst.com", legacy_investor_ids: ["g1"] });
    const p = planFirm({ name: "General Catalyst", website: "https://generalcatalyst.com", type: "vc", legacy_ids: [] }, mergeLayers([{ label: "L", rows: [r({ firm: "General Catalyst", field: "stages", value: "Seed", quote: "We invest at Seed" })] }]).get("General Catalyst"));
    const res = await applyPlans([p], db, "2026-12-02"); expect(res.firms_created).toBe(0); expect(db.firms.size).toBe(1); expect([...db.firms.values()][0].stages).toEqual(["Seed"]);
  });
});
