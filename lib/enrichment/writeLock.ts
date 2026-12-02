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

/**
 * Owner, 2026-12-02: a wet write from a locked list the owner approved needs no regression pass file. All of these hold, or the pass file is needed as before:
 *   WRITE_LOCK is set (the file is read: a lock that cannot be read throws), OWNER_APPROVED=aviv, HOLD_STATUS_CHANGES=1 (no status change is written), and the write is from saved data (FROM_COLLECTED).
 * Every value written is in the list (lockedOutLines holds the rest); a value the code makes that the list does not hold is counted here and the run ends with a failing exit code.
 */
export function gateSkippedByOwnerLock(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!env.WRITE_LOCK || env.OWNER_APPROVED !== "aviv" || env.HOLD_STATUS_CHANGES !== "1" || !env.FROM_COLLECTED) return false;
  lockedSet();
  return true;
}
const notInList: string[] = [];
export const noteNotInList = (company: string, field: string): void => { notInList.push(`${company}: ${field}`); };
/** A line the lock holds back counts as a STOP only when the write would otherwise have written it: its field is open, and no other rule had dropped it already (a field that is not open, or a name the check refuses, is never written anyway). */
export function wouldHaveBeenWritten(field: string, open: readonly string[] | undefined, alreadyDropped: boolean): boolean {
  if (alreadyDropped) return false;
  return !open || open.some((f) => field === f || field.startsWith(`${f}_`));
}
export const notInListCount = (): string[] => notInList;

/** The lines as the lock must compare them: the text the write would write, i.e. after the report's rules changed some (a round's type → Unknown, its lead taken out). The owner approved that text, not the raw one (owner, 2026-12-02: 21 rounds held by mistake). */
export function linesAsWritten(lines: Array<{ field: string; after: unknown }>, changed: Map<number, string>): Array<{ field: string; after: unknown }> {
  return lines.map((l, i) => ({ field: l.field, after: changed.get(i) ?? l.after }));
}
