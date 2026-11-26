import { describe, expect, it } from "vitest";
import { buildExport, checkPassword, cleanField, exportFileName, initialsOf, profileLine } from "./profile";

describe("profile helpers", () => {
  it("makes initials from the name, else the email", () => {
    expect(initialsOf("Aviv Perez", null)).toBe("AP");
    expect(initialsOf("Cher", null)).toBe("CH");
    expect(initialsOf("  ", "zed@x.com")).toBe("ZE");
    expect(initialsOf(null, null)).toBe("?");
  });
  it("joins only the parts that are set", () => {
    expect(profileLine(["Partner", null, " Israel "])).toBe("Partner · Israel");
    expect(profileLine([null, "", undefined])).toBe("");
  });
  it("cleans a field", () => {
    expect(cleanField("  a   b  ")).toBe("a b");
    expect(cleanField("   ")).toBeNull();
    expect(cleanField("x".repeat(500), 10)).toHaveLength(10);
  });
  it("checks a new password", () => {
    expect(checkPassword("short", "short")).toBe("short");
    expect(checkPassword("longenough1", "different1")).toBe("mismatch");
    expect(checkPassword("longenough1", "longenough1")).toBeNull();
  });
  it("builds the export", () => {
    const now = new Date("2026-11-19T10:00:00Z");
    const out = JSON.parse(buildExport([{ table: "alpha_notes", rows: [{ id: 1 }] }], ["alpha_bench"], now));
    expect(out).toEqual({ exported_at: "2026-11-19T10:00:00.000Z", skipped: ["alpha_bench"], alpha_notes: [{ id: 1 }] });
    expect(exportFileName(now)).toBe("alphamap-export-2026-11-19.json");
  });
});
