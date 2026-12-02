/**
 * lib/enrichment/writeDiff.ts — what a write would change in a value the database already holds (owner, 2026-12-02: "the write only fills what is empty — show every existing value that would change").
 * The patch of a company is a set of columns; a column the row holds already is either replaced (a scalar) or merged (a list of people, news, competitors…). For each column with a value on file:
 *   - a scalar that differs: "replaced" (old → new);
 *   - a list: each entry on file is matched to its entry in the patch (people by name, anything else by its JSON); an entry that differs: for each of its fields, "filled" when it was empty on file and
 *     "replaced" when it held a value; an entry on file that is not in the patch: "removed". Entries the patch adds are not listed (they are new, nothing on file is touched).
 * Pure: the writer calls it only when it is asked to (EXISTING_CHANGES_FILE), so a normal write is as it was.
 */
import { samePersonName } from "./linkedin.ts";

export interface ExistingChange { column: string; kind: "replaced" | "filled" | "removed"; entry?: string; subfield?: string; old: unknown; next: unknown }

const empty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const nameOf = (e: unknown): string | null => (e && typeof e === "object" && typeof (e as { name?: unknown }).name === "string" ? (e as { name: string }).name : null);

export function existingChanges(row: Record<string, unknown>, patch: Record<string, unknown>): ExistingChange[] {
  const out: ExistingChange[] = [];
  for (const [column, next] of Object.entries(patch)) {
    const old = row[column];
    if (empty(old) || same(old, next)) continue;
    if (!Array.isArray(old) || !Array.isArray(next)) { out.push({ column, kind: "replaced", old, next }); continue; }
    for (const o of old) {
      const n = nameOf(o);
      const match = n ? next.find((x) => { const m = nameOf(x); return !!m && samePersonName(m, n); }) : next.find((x) => same(x, o));
      if (!match) { out.push({ column, kind: "removed", entry: n ?? JSON.stringify(o).slice(0, 80), old: o, next: null }); continue; }
      if (same(match, o) || typeof o !== "object" || o === null) continue;
      for (const [k, v] of Object.entries(match as Record<string, unknown>)) {
        const was = (o as Record<string, unknown>)[k];
        if (same(was, v)) continue;
        out.push({ column, kind: empty(was) ? "filled" : "replaced", entry: n ?? undefined, subfield: k, old: was ?? null, next: v });
      }
      for (const k of Object.keys(o as Record<string, unknown>)) if (!(k in (match as Record<string, unknown>)) && !empty((o as Record<string, unknown>)[k])) out.push({ column, kind: "removed", entry: n ?? undefined, subfield: k, old: (o as Record<string, unknown>)[k], next: null });
    }
  }
  return out;
}
