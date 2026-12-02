import { describe, it, expect, afterEach } from "vitest";
import { writeFileSync, mkdtempSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { lockedOutLines, lockedSet, gateSkippedByOwnerLock, noteNotInList, notInListCount, wouldHaveBeenWritten, linesAsWritten } from "./writeLock";
import { keepPlaceholderEntries } from "./people";

describe("owner, 2026-12-02: the locked write list", () => {
  afterEach(() => { delete process.env.WRITE_LOCK; });
  it("no lock: nothing is held", () => { expect(lockedOutLines("c1", [{ field: "description", after: "x" }])).toEqual([]); });
  it("only what the approved report holds is written", () => {
    const f = join(mkdtempSync(join(tmpdir(), "lock-")), "approved.csv");
    writeFileSync(f, "company_id,company,field,before,after\r\nc1,A,description,,A makes boats\r\nc1,A,founder,,Ann Lee — Co-founder\r\nc2,B,description,,B makes cars\r\n");
    process.env.WRITE_LOCK = f;
    expect(lockedSet()!.size).toBe(3);
    expect(lockedOutLines("c1", [{ field: "description", after: "A makes boats" }, { field: "founder", after: "Ann Lee — Founder" }, { field: "round", after: "Seed $2M" }])).toEqual([1, 2]);
    expect(lockedOutLines("c3", [{ field: "description", after: "A makes boats" }])).toEqual([0]);
  });
  it("a lock that cannot be read stops the write", () => {
    process.env.WRITE_LOCK = "/nonexistent/approved.csv";
    expect(() => lockedSet()).toThrow(/missing/);
  });
});

describe("owner, 2026-12-02: the '<UNKNOWN>' placeholder", () => {
  const onFile = [{ name: "<UNKNOWN>", linkedin_url: null }, { name: "Ann Lee", title: "CEO" }];
  const cleaned = [{ name: "Ann Lee", title: "CEO" }];
  it("is kept unless the owner asks to remove it", () => {
    expect(keepPlaceholderEntries(onFile, cleaned, false).map((x) => x.name)).toEqual(["Ann Lee", "<UNKNOWN>"]);
  });
  it("removed only when it holds no other field, and each removal is said", () => {
    const said: string[] = [];
    expect(keepPlaceholderEntries(onFile, cleaned, true, (m) => said.push(m)).map((x) => x.name)).toEqual(["Ann Lee"]);
    expect(said).toHaveLength(1);
    const said2: string[] = [];
    expect(keepPlaceholderEntries([{ name: "<UNKNOWN>", title: "CTO" }], [], true, (m) => said2.push(m)).map((x) => x.name)).toEqual(["<UNKNOWN>"]);
    expect(said2[0]).toMatch(/other fields \(title\)/);
  });
});

import { verifiedAcquisition, resetVerifiedCache } from "./acquisitionVerified";
describe("owner, 2026-12-02: a purchase the owner verified", () => {
  it("is found by the company's name, only when approved by the owner; an entry with no quote has none", () => {
    const f = join(mkdtempSync(join(tmpdir(), "ver-")), "v.json");
    writeFileSync(f, JSON.stringify({ verified: [{ company: "Codecov", acquirer: "Harness", date: "2026-06-02", url: "https://www.harness.io/press-and-news/harness-acquires-codecov", quote: null, approved_by: "aviv", approved_on: "2026-12-02" }, { company: "Other", acquirer: "X", date: "2026-01-01", url: "u", quote: "q", approved_by: "someone", approved_on: "2026-12-02" }] }));
    resetVerifiedCache();
    expect(verifiedAcquisition("CODECOV", f)).toMatchObject({ acquirer: "Harness", quote: null });
    expect(verifiedAcquisition("Other", f)).toBeNull();
    resetVerifiedCache();
  });
});

describe("owner, 2026-12-02: a locked list the owner approved is written without the regression pass file", () => {
  const f = join(mkdtempSync(join(tmpdir(), "lock2-")), "approved.csv");
  writeFileSync(f, "company_id,company,field,before,after\r\nc1,A,description,,A makes boats\r\n");
  const ok = { WRITE_LOCK: f, OWNER_APPROVED: "aviv", HOLD_STATUS_CHANGES: "1", FROM_COLLECTED: "collected/batch_10" } as NodeJS.ProcessEnv;
  afterEach(() => { delete process.env.WRITE_LOCK; });
  it("all four conditions: skipped", () => { expect(gateSkippedByOwnerLock(ok)).toBe(true); });
  it("any one missing: the pass file is needed", () => {
    for (const k of ["WRITE_LOCK", "OWNER_APPROVED", "HOLD_STATUS_CHANGES", "FROM_COLLECTED"]) expect(gateSkippedByOwnerLock({ ...ok, [k]: undefined })).toBe(false);
    expect(gateSkippedByOwnerLock({ ...ok, OWNER_APPROVED: "someone" })).toBe(false);
    expect(gateSkippedByOwnerLock({ ...ok, HOLD_STATUS_CHANGES: "0" })).toBe(false);
  });
  it("a lock that cannot be read stops the write, never skips the gate", () => {
    process.env.WRITE_LOCK = "/nonexistent/x.csv";
    expect(() => gateSkippedByOwnerLock({ ...ok, WRITE_LOCK: "/nonexistent/x.csv" })).toThrow(/missing/);
  });
  it("a value that is not in the list is counted", () => { noteNotInList("A", "round"); expect(notInListCount()).toContain("A: round"); });
});

describe("owner, 2026-12-02: what counts as 'not in the locked list' (a STOP)", () => {
  const open = ["round", "founder", "founder_linkedin", "description"];
  it("an open field the write would have written counts", () => { expect(wouldHaveBeenWritten("round", open, false)).toBe(true); expect(wouldHaveBeenWritten("description_what_only", open, false)).toBe(true); });
  it("a field that is not open (leader_linkedin, name_proposal) never counts", () => { expect(wouldHaveBeenWritten("leader_linkedin", open, false)).toBe(false); expect(wouldHaveBeenWritten("name_proposal", open, false)).toBe(false); });
  it("a line another rule had already dropped (a junk founder name) never counts", () => { expect(wouldHaveBeenWritten("founder", open, true)).toBe(false); });
});

describe("owner, 2026-12-02: the lock compares the text the write would write", () => {
  it("a round the report's rules rewrote (type → Unknown, lead out) is held or written by its rewritten text", () => {
    const f = join(mkdtempSync(join(tmpdir(), "lock3-")), "approved.csv");
    writeFileSync(f, "company_id,company,field,before,after\r\nc1,A,round,,Unknown $10M · 2018-02 (month only)\r\n");
    process.env.WRITE_LOCK = f;
    const raw = [{ field: "round", after: "Other $10M · 2018-02 (month only) · lead Spark Capital" }];
    expect(lockedOutLines("c1", raw)).toEqual([0]);                                                       // the raw text is not what was approved
    expect(lockedOutLines("c1", linesAsWritten(raw, new Map([[0, "Unknown $10M · 2018-02 (month only)"]])))).toEqual([]);   // the written text is
    delete process.env.WRITE_LOCK;
  });
});
