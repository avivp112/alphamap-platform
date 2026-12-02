/**
 * lib/enrichment/acquisitionJudge.ts — the two purchase rules (acquisitionRules.ts) applied to a purchase the news gave, from what a run collected. One place for the two roads a purchase takes: the status the writer puts in
 * the row (writeCompany.ts) and the `acquired` row of the report that the gate, the candidates and the owner read (bulk_enrich_v2.ts) — they had read the news apart, and the rules reached only the first (2026-12-02: the
 * three versions of the check on the 43 purchases of batch 9 gave the same result because the report's road was not under the rules). ACQUISITION_RULES=off: no rules (null); =v1 the first version; otherwise the second.
 * A purchase the owner verified from a primary source (acquisitionVerified.ts) takes the place of the news' own.
 */
import { judgeAcquisition, type AcquisitionJudgement } from "./acquisitionRules.ts";
import { acquirerIn, buyerKey } from "./acquisition.ts";

export interface JudgeInput {
  companyName: string; website: string | null; foundedYear: number | null;
  claim: { acquirer: string; date: string | null; url: string; quote: string };
  sources: Array<{ url: string; title?: string | null; content?: string | null; source_type?: string | null }>;
  news: Array<{ title?: string | null; url: string }>;
}

export function judgeClaim(o: JudgeInput): AcquisitionJudgement | null {
  if (process.env.ACQUISITION_RULES === "off") return null;
  const src = o.sources.find((x) => x.url === o.claim.url);
  return judgeAcquisition({
    version: process.env.ACQUISITION_RULES === "v1" ? "v1" : "v2",
    companyName: o.companyName, companyWebsite: o.website, foundedYear: o.foundedYear,
    acquirer: o.claim.acquirer, date: o.claim.date, url: o.claim.url, sourceType: src?.source_type ?? null,
    agreeing: o.news.filter((n) => n.url !== o.claim.url && (() => { const a = acquirerIn(n.title ?? "", o.companyName); return !!a && buyerKey(a.acquirer) === buyerKey(o.claim.acquirer); })()).map((n) => n.url),
    text: `${src?.title ?? ""}\n${src?.content ?? ""}\n${o.claim.quote}`,
    ownSiteText: o.sources.filter((x) => x.source_type === "company_site").map((x) => x.content ?? "").join("\n").slice(0, 40_000),
  });
}
/** Why a purchase the rules did not accept was held, in a sentence: what failed. */
export function heldBecause(j: AcquisitionJudgement): string {
  const why: string[] = [];
  if (j.identity.verdict !== "ok") why.push(`identity ${j.identity.verdict === "mismatch" ? "does not match" : "not shown"} — ${j.identity.how}`);
  if (j.direction.verdict === "not_party_release") why.push(`direction — ${j.direction.how}`);
  return why.join("; ") || "not accepted";
}
