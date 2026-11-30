/**
 * lib/funds/firmReport.ts — the dry-run report: one numbered row per value (accepted, rejected with its reason, flagged), the file Aviv samples before anything is written.
 * Same idea as v2's batch report: numbers (f1.1, f1.2 …) so a verdict can be "wrong: f3.7".
 */
import { callCostUsd } from "../enrichment/models.ts";
import type { FirmRun } from "./firmRun.ts";
import { seniorCount } from "./partners.ts";
import { describeFirm } from "./describe.ts";

export interface ReportRow { id: string; firm: string; field: string; status: "accepted" | "rejected" | "flag" | "not_enriched" | "computed"; value: string; reason: string; source_url: string; source_type: string; quote: string; quote_original: string; quote_translated: string; role_class: string; extra: string }

export function reportRows(runs: FirmRun[], batch = 1): ReportRow[] {
  const rows: ReportRow[] = [];
  runs.forEach((run, fi) => {
    let n = 0; const id = () => `f${batch}.${fi + 1}.${++n}`;
    const base = (o: Partial<ReportRow>): ReportRow => ({ id: id(), firm: run.firm.name, field: "", status: "accepted", value: "", reason: "", source_url: "", source_type: "", quote: "", quote_original: "", quote_translated: "", role_class: "", extra: "", ...o });
    if (run.notEnriched || !run.result) { rows.push(base({ field: "(nothing)", status: "not_enriched", reason: run.notEnriched ?? "no result" })); return; }
    for (const a of run.result.accepted) rows.push(base({ field: a.field, value: a.value, source_url: a.source_url, source_type: a.source_type, quote: a.quote, quote_original: a.quote_original, quote_translated: a.quote_translated ?? "", extra: Object.entries(a.extra ?? {}).map(([k, v]) => `${k}=${v}`).join("; ") }));
    for (const p of run.result.partners) rows.push(base({ field: "partner", value: `${p.full_name} — ${p.title}`, source_url: p.source_url, quote: p.quote, role_class: p.role_class, extra: `seniority=${p.seniority}${p.background ? `; background=${p.background}` : ""}` }));
    { const acc = (f: string) => run.result!.accepted.find((x) => x.field === f)?.value ?? "", split = (v: string) => v.split(" | ").map((x) => x.trim()).filter(Boolean);
      const ref: Record<string, string> = {}; for (const f of ["stages", "sectors", "geographies", "headquarters", "founded_year"]) { const r = rows.find((x) => x.firm === run.firm.name && x.field === f && x.status === "accepted"); if (r) ref[f] = r.id; } { const r = rows.find((x) => x.firm === run.firm.name && x.field === "investor_type" && x.status === "accepted"); ref.type = run.firm.given_type ? "aviv_list" : r?.id ?? ""; }
      const d = describeFirm({ refs: ref, name: run.firm.name, type: run.firm.given_type || acc("investor_type"), stages: split(acc("stages")), sectors: split(acc("sectors")), geographies: split(acc("geographies")), headquarters: acc("headquarters"), founded_year: acc("founded_year") });
      if (d) rows.push(base({ field: "description", status: "computed", value: d.text, extra: `built from: ${d.inputs.join(", ")}; the platform's own sentence, one structure for every firm` })); }
    { const c = seniorCount(run.result.partners); rows.push(base({ field: "senior_investors", status: "computed", value: String(c.value), extra: `n_people=${c.n}; senior=${c.senior}; unknown=${c.unknown}; shown as "unknown" when more than 30% of the people have no known role or none were found` })); }
    for (const c of run.result.portfolio) rows.push(base({ field: "portfolio", value: c.company_name, source_url: c.source_url, extra: `status=${c.status}; section=${c.section}` }));
    for (const d of run.result.dropped) rows.push(base({ field: d.field, status: "rejected", value: d.value, reason: d.reason, quote: d.quote ?? "" }));
    for (const f of run.result.flags) rows.push(base({ field: "(flag)", status: "flag", reason: f }));
  });
  return rows;
}

const q = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows: Array<Record<string, unknown>>): string => rows.length ? "﻿" + [Object.keys(rows[0]).join(","), ...rows.map((r) => Object.values(r).map(q).join(","))].join("\n") + "\n" : "";

/** A cost estimate BEFORE any paid call: input ≈ the pages' characters / 3.7 + the prompt, output ≈ 2K tokens. Haiku 5.5 by default. */
export function estimateCostUsd(nFirms: number, model: string, avgPageChars = 45_000, outTokens = 2_200, calls = 1)  /* measured: a focused run (5 calls) of 54 firms cost $1.51 = $0.028 a firm: each call carries ~190K characters of pages */: { perFirm: number; total: number } {
  const perFirm = calls * callCostUsd(model, { inputTokens: Math.round(avgPageChars / 3.7) + 1_200, outputTokens: Math.round(outTokens / Math.max(1, calls) * 1.3) });
  return { perFirm, total: perFirm * nFirms };
}

export function summarize(runs: FirmRun[], costUsd: number): Record<string, unknown> {
  const rows = reportRows(runs);
  const by = (s: string) => rows.filter((r) => r.status === s).length;
  const fields = new Map<string, { accepted: number; rejected: number }>();
  for (const r of rows) if (r.status === "accepted" || r.status === "rejected") { const f = fields.get(r.field) ?? { accepted: 0, rejected: 0 }; f[r.status]++; fields.set(r.field, f); }
  return { firms: runs.length, enriched: runs.filter((r) => r.result).length, not_enriched: runs.filter((r) => !r.result).length, accepted: by("accepted"), rejected: by("rejected"), flags: by("flag"), cost_usd: Number(costUsd.toFixed(4)), per_field: Object.fromEntries([...fields].map(([k, v]) => [k, { ...v, accept_rate: Number((v.accepted / Math.max(1, v.accepted + v.rejected)).toFixed(2)) }])) };
}
