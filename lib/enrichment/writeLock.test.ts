import { describe, it, expect, afterEach } from "vitest";
import { writeFileSync, mkdtempSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { lockedOutLines, lockedSet } from "./writeLock";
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
