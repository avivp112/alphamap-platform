/**
 * lib/funds/writeApply.ts — applies a write plan through an adapter (the database in scripts/funds_write.ts, a memory in the tests).
 * Idempotent and history-keeping: running it twice writes nothing the second time; a changed value CLOSES the old provenance row (valid_to) and inserts the new one, nothing is deleted.
 * Never writes null over a value; never touches the type of firm after the firm exists (Aviv's list decides it).
 */
import type { FirmPlan, Prov } from "./writePlan.ts";

export interface ProvRow { id?: string; entity_type: string; entity_id: string; field: string; value: unknown; source_url: string | null; source_type: string; evidence_quote: string | null; quote_original: string | null; quote_translated: string | null; as_of: string | null; valid_from: string; valid_to: string | null }
export interface FundsDb {
  findFirm(name: string): Promise<{ id: string; legacy_investor_ids?: string[] | null } | null>;
  insertFirm(row: Record<string, unknown>): Promise<{ id: string }>;
  updateFirm(id: string, cols: Record<string, unknown>): Promise<void>;
  upsertPerson(firmId: string, p: { full_name: string; title: string; role_class: string; seniority: string; background: string | null }): Promise<{ id: string }>;
  currentProv(entityType: string, entityId: string, field: string): Promise<ProvRow[]>;
  closeProv(ids: string[], validTo: string): Promise<void>;
  insertProv(rows: ProvRow[]): Promise<void>;
}
export interface ApplyResult { firms_created: number; firms_updated: number; people: number; prov_inserted: number; prov_closed: number }

const key = (v: unknown) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort()) : x));
const isDate = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function applyPlans(plans: FirmPlan[], db: FundsDb, today: string): Promise<ApplyResult> {
  const res: ApplyResult = { firms_created: 0, firms_updated: 0, people: 0, prov_inserted: 0, prov_closed: 0 };
  const sync = async (entityType: string, entityId: string, provs: Prov[]) => {
    const byField = new Map<string, Prov[]>(); for (const p of provs) byField.set(p.field, [...(byField.get(p.field) ?? []), p]);
    for (const [field, news] of byField) {
      const cur = await db.currentProv(entityType, entityId, field), have = new Map(cur.map((c) => [key(c.value), c])), want = new Map(news.map((n) => [key(n.value), n]));
      const toClose = cur.filter((c) => !want.has(key(c.value))).map((c) => c.id!).filter(Boolean);
      if (toClose.length) { await db.closeProv(toClose, today); res.prov_closed += toClose.length; }
      const toAdd = news.filter((n) => !have.has(key(n.value))).map((n): ProvRow => ({ entity_type: entityType, entity_id: entityId, field, value: n.value, source_url: n.source_url, source_type: n.source_type, evidence_quote: n.evidence_quote, quote_original: n.quote_original, quote_translated: n.quote_translated, as_of: isDate(n.as_of) ? n.as_of : null, valid_from: today, valid_to: null }));
      if (toAdd.length) { await db.insertProv(toAdd); res.prov_inserted += toAdd.length; }
    }
  };
  for (const p of plans) {
    const cols = { ...p.columns }; if (cols.aum_as_of && !isDate(String(cols.aum_as_of))) delete cols.aum_as_of;
    let firm = await db.findFirm(p.name);
    if (!firm) { firm = await db.insertFirm({ name: p.name, website: p.website, depth: "full", on_aviv_list: true, investor_type: p.investor_type, scope_status: "in_scope", legacy_investor_ids: p.legacy_investor_ids, ...cols }); res.firms_created++; }
    else {
      // the list records this entity IS: added to what is there (never removed), also for a firm that already exists
      const have = firm.legacy_investor_ids ?? [], merged = [...new Set([...have, ...p.legacy_investor_ids])];
      if (merged.length !== have.length) cols.legacy_investor_ids = merged;
      if (Object.keys(cols).length) { await db.updateFirm(firm.id, { ...cols, updated_at: new Date().toISOString() }); res.firms_updated++; }
    }
    await sync("firm", firm.id, p.prov);
    for (const person of p.people) { const { id } = await db.upsertPerson(firm.id, { full_name: person.full_name, title: person.title, role_class: person.role_class, seniority: person.seniority, background: person.background }); res.people++; await sync("person", id, [{ ...person.prov, field: "person.title" }]); }
  }
  return res;
}
