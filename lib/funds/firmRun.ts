/**
 * lib/funds/firmRun.ts — one firm, start to finish, with the network and the model injected (so the whole path is tested offline):
 * read the firm's own pages → label the sources → translate what is not English → extract → verify. Writes NOTHING: the caller decides (dry run first, sample, then write).
 */
import { buildLabeledSources, type LabeledSource, type RawSearchResult } from "../enrichment/sources.ts";
import { registrableDomain } from "./domain.ts";
import type { FirmPage } from "./firmPages.ts";
import type { FirmExtraction, FirmInput } from "./firmExtract.ts";

export interface Usage { inputTokens: number; outputTokens: number; cacheWriteTokens?: number; cacheReadTokens?: number }
export interface RunDeps {
  fetchPages(website: string): Promise<FirmPage[]>;
  extract(firm: FirmInput, sources: LabeledSource[]): Promise<{ result: FirmExtraction; usage: Usage; stopReason: string | null }>;
  translate?(sources: LabeledSource[]): Promise<number>;
}
export interface FirmRun { firm: FirmInput; pages: Array<{ url: string; kind: string; provider: string; chars: number }>; sources: LabeledSource[]; result: FirmExtraction | null; usage: Usage | null; notEnriched: string | null }

export async function runFirm(firm: FirmInput, deps: RunDeps): Promise<FirmRun> {
  const pages = await deps.fetchPages(firm.website);
  const summary = pages.map((p) => ({ url: p.url, kind: p.kind, provider: p.provider, chars: p.content.length }));
  if (!pages.length) return { firm, pages: summary, sources: [], result: null, usage: null, notEnriched: "website_unreadable: none of the firm's own pages could be read" };
  const raw: RawSearchResult[] = pages.map((p) => ({ url: p.url, content: p.content, prompt_content: p.prompt_content, provider: p.provider, query_label: "website" }));
  const sources = buildLabeledSources(raw, registrableDomain(firm.website));
  if (deps.translate) await deps.translate(sources);
  const { result, usage, stopReason } = await deps.extract(firm, sources);
  if (stopReason === "max_tokens") result.flags.push("extraction_cut_at_max_tokens: the answer may be incomplete");
  return { firm, pages: summary, sources, result, usage, notEnriched: null };
}
