import { describe, it, expect } from "vitest";
import { whyNotEnriched, notEnrichedReport, NOT_ENRICHED_LABEL } from "./notEnriched";

describe("owner, 2026-12-02: a company cut by the 5-minute cap is in the report, as its own line", () => {
  it("is 'timeout', not 'error'", () => {
    expect(whyNotEnriched("error", "timeout", undefined, "https://x.com")).toBe("timeout");
    expect(whyNotEnriched("error", "search_unavailable", undefined, "https://x.com")).toBe("error");
    expect(NOT_ENRICHED_LABEL.timeout).toMatch(/5 minutes/);
  });
  it("shows in the report's counts", () => {
    const lines = notEnrichedReport([{ company: "A", website: "https://a.com", why: "timeout", detail: "" }, { company: "B", website: "https://b.com", why: "error", detail: "" }], 10);
    expect(lines.join("\n")).toMatch(/did not finish in 5 minutes/);
  });
});
