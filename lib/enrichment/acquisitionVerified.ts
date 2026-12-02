/**
 * lib/enrichment/acquisitionVerified.ts — a purchase the owner has verified from a primary source (eval/acquisition_verified.json), which stands in front of what the news says (owner, 2026-12-02: Codecov, bought by Harness
 * on 2 June 2026 — Harness's own press release; before that by Sentry, 2022-11). Keyed by the company's name, folded. An entry names its source and who approved it; its evidence quote is the release's own words, and without
 * a quote the status is not written (a value needs the words that say it) — it is listed.
 */
import { existsSync, readFileSync } from "fs";

export interface VerifiedAcquisition {
  company: string; acquirer: string; date: string; url: string;
  /** The release's own words, copied from the page. Null until someone has read the page. */
  quote: string | null;
  previous?: Array<{ acquirer: string; date: string }>;
  approved_by: string; approved_on: string; note?: string;
}
const fold = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
let cache: Map<string, VerifiedAcquisition> | null = null;
export function verifiedAcquisition(companyName: string, file = process.env.ACQUISITION_VERIFIED_FILE ?? "eval/acquisition_verified.json"): VerifiedAcquisition | null {
  if (!cache) {
    cache = new Map();
    if (existsSync(file)) for (const v of ((JSON.parse(readFileSync(file, "utf8")) as { verified?: VerifiedAcquisition[] }).verified ?? [])) if (v.approved_by === "aviv") cache.set(fold(v.company), v);
  }
  return cache.get(fold(companyName)) ?? null;
}
export const resetVerifiedCache = () => { cache = null; };
