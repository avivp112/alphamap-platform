/**
 * lib/enrichment/writeLock.ts — the locked write list (owner, 2026-12-02). WRITE_LOCK=<csv>: the report of the approved preview (columns company_id, field, after). The write then writes only the values that file holds;
 * a value the code makes now that the file does not hold (the code changed after the owner read the preview, or the data did) is held back and listed. Nothing is collected again. Pure but for the one file read.
 */
import { existsSync, readFileSync } from "fs";
import { parseCsv } from "./acceptance.ts";

let cache: { file: string; keys: Set<string> } | null = null;
const keyOf = (id: string, field: string, after: string) => `${id}|${field}|${after}`;

/** The locked set, or null when WRITE_LOCK is not set. A set but missing file stops the write: a lock that cannot be read must not be taken for no lock. */
export function lockedSet(): Set<string> | null {
  const f = process.env.WRITE_LOCK;
  if (!f) return null;
  if (cache?.file === f) return cache.keys;
  if (!existsSync(f)) throw new Error(`WRITE_LOCK=${f} is missing — nothing is written`);
  const [h, ...b] = parseCsv(readFileSync(f, "utf8").replace(/^﻿/, ""));
  const ix = (c: string) => h.indexOf(c);
  if (ix("company_id") < 0 || ix("field") < 0 || ix("after") < 0) throw new Error(`WRITE_LOCK=${f} has no company_id / field / after columns`);
  const keys = new Set(b.filter((r) => r[ix("field")] && r[ix("field")] !== "(nothing)").map((r) => keyOf(r[ix("company_id")], r[ix("field")], r[ix("after")] ?? "")));
  cache = { file: f, keys };
  return keys;
}

/** The indexes of the lines of one company that the lock does not hold. */
export function lockedOutLines(companyId: string, lines: Array<{ field: string; after: unknown }>, lock: Set<string> | null = lockedSet()): number[] {
  if (!lock) return [];
  const out: number[] = [];
  lines.forEach((l, i) => { const text = typeof l.after === "string" ? l.after : JSON.stringify(l.after); if (!lock.has(keyOf(companyId, l.field, text))) out.push(i); });
  return out;
}
