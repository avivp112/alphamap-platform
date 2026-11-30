import { describe, it, expect } from "vitest";
import { runFirm, type RunDeps } from "./firmRun.ts";
import { processFirmExtractionResponse } from "./firmExtract.ts";
import { reportRows, toCsv, estimateCostUsd, summarize } from "./firmReport.ts";
import { registrableDomain, slugOf } from "./domain.ts";
import type { FirmPage } from "./firmPages.ts";

const HOME = "Acme Ventures is a venture capital firm headquartered in London, United Kingdom. We invest in seed companies. Founded in 2012.";
const page = (url: string, content: string, kind: any): FirmPage => ({ url, content, prompt_content: content, provider: "jina", kind });
const deps = (pages: FirmPage[]): RunDeps => ({
  fetchPages: async () => pages,
  extract: async (firm, sources) => ({ result: processFirmExtractionResponse({
    headquarters: { city: "London", country: "United Kingdom", source_id: "W1", evidence_quote: "Acme Ventures is a venture capital firm headquartered in London, United Kingdom." },
    founded_year: { value: 2012, source_id: "W1", evidence_quote: "Founded in 2012." },
    check_size: { value: "$9M", source_id: "W1", evidence_quote: "We write $9M cheques." },
  }, sources, firm), usage: { inputTokens: 12_000, outputTokens: 900 }, stopReason: "tool_use" }),
});

describe("runFirm + report", () => {
  it("a firm whose site reads is enriched; the report numbers every value and lists the rejected one with its reason", async () => {
    const run = await runFirm({ name: "Acme Ventures", website: "https://www.acme.vc", given_type: "vc" }, deps([page("https://www.acme.vc", HOME, "home")]));
    expect(run.notEnriched).toBeNull(); expect(run.sources[0].source_type).toBe("company_site");
    const rows = reportRows([run]);
    expect(rows.map((r) => r.id)).toEqual(["f1.1.1", "f1.1.2", "f1.1.3", "f1.1.4", "f1.1.5"]); expect(rows.find((r) => r.field === "senior_investors")).toMatchObject({ status: "computed", value: "unknown" });   // the last row is the computed count of senior investors
    expect(rows.filter((r) => r.status === "accepted").map((r) => r.field)).toEqual(["headquarters", "founded_year"]);
    expect(rows.find((r) => r.status === "rejected")).toMatchObject({ field: "check_size", reason: "evidence_mismatch" });
    expect(toCsv(rows as any)).toContain("evidence_mismatch");
  });
  it("a firm whose site cannot be read is listed as not enriched, with the reason", async () => {
    const run = await runFirm({ name: "Ghost Capital", website: "https://ghost.example" }, deps([]));
    expect(run.result).toBeNull(); expect(reportRows([run])[0]).toMatchObject({ status: "not_enriched" });
  });
  it("cost is estimated before the run, and the summary counts per field", async () => {
    const e = estimateCostUsd(37, "claude-haiku-5-5"); expect(e.total).toBeGreaterThan(0); expect(e.total).toBeLessThan(1);
    const run = await runFirm({ name: "Acme Ventures", website: "https://www.acme.vc" }, deps([page("https://www.acme.vc", HOME, "home")]));
    expect((summarize([run], 0.003).per_field as any).check_size).toMatchObject({ accepted: 0, rejected: 1 });
  });
  it("helpers", () => { expect(registrableDomain("https://www.acme.co.uk/team")).toBe("acme.co.uk"); expect(registrableDomain("acme.vc")).toBe("acme.vc"); expect(slugOf("Bain Capital Ventures")).toBe("bain-capital-ventures"); });
});
