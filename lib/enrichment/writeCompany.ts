// =============================================================================
// lib/enrichment/writeCompany.ts — enrichment v2's Stage 10: what a collected
// company (lib/enrichment/collect.ts) writes to startups, funding_rounds,
// headcount_history, startup_sub_sectors and field_provenance.
//
// Moved verbatim out of scripts/bulk_enrich_v2.ts (2026-10-19) so the check
// worker writes an admin-approved company by exactly the same rules as the
// bulk run (worker/promote.ts). Only the inputs changed: the database client,
// the run flags and the domain index are passed in instead of read from the
// script's globals.
// =============================================================================

import { appendFileSync } from "fs";
import { existingChanges } from "./writeDiff.ts";
import { judgeAcquisition, domainOf, hostOf } from "./acquisitionRules.ts";
import { keepPlaceholderEntries } from "./people.ts";
import { lockedOutLines } from "./writeLock.ts";
import { verifiedAcquisition } from "./acquisitionVerified.ts";
import type { LabeledSource } from "./sources.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CollectedCompany, V2StartupRow } from "./collect.ts";
import { filterCrossSectorTags, industryFromTaxonomy, type SectorTaxonomy } from "./extractProfile.ts";
import { normalizeUrlForMatch } from "./extractMarket.ts";
import { normalizeIsoDate, appendNew, reconcileOnFile, isSameRound } from "./assemble.ts";
import { fetchArticleOgImage } from "./ogImage.ts";
import { claimFromEvents, detectAcquisition, acquirerIn, buyerKey } from "./acquisition.ts";
import { detectClosure } from "./closure.ts";
import { gateLines, parseRoundLine, pruneOfficeFromPatch } from "./reportGate.ts";
import { ruleOf } from "./ruleRegistry.ts";
import { brandFromTexts } from "./rowRules.ts";
import { leaderRoleEvidence, cleanPeople, mergeFoundersByName, isFounderEntry, cleanFounderTitle, canonicalTitle, founderTitleFromQuote, attachFounderLinks } from "./people.ts";
import { samePersonName } from "./linkedin.ts";
import { checkHeadcountOutlier } from "./validation.ts";
import { screenPoints, type HistoryPoint } from "./headcountHistory.ts";
import { supportedTags } from "./quoteFinder.ts";
import { extractionPoints } from "./headcountSources.ts";
import { stripTrackingParams, sameNewsEvent } from "./newsRelevance.ts";
import { profileSourceAllowed } from "./roundSources.ts";
import { countryFromLocationQuote } from "./location.ts";
import { retireReplacedExecutives } from "./update.ts";
import { MAJOR_CITIES } from "./majorCities.ts";
import { normalizeForMatch } from "./evidence.ts";
import { computeTotalRaised, computeDebtRaised, normalizeRoundType } from "./rounds.ts";
import { computeFieldConfidence, meetsProfileThreshold } from "./confidence.ts";
import { markTranslatedQuote, quotePair } from "./translate.ts";
import { roundFieldEvidence, evidencedFillPatch } from "./roundProvenance.ts";
import { startupChanges, roundInsertChange, roundUpdateChanges, type FieldChangeRow } from "./runChanges.ts";
import { hintKey, type RoundHint } from "./hints.ts";
import { cleanNarrative, verifierFrom } from "./narrative.ts";
import {
  decideScalarWrite, decideHeadcountUpdate, mergePeople, appendDatedFigures, fillScalarIfNull, type CandidateValue,
} from "./write.ts";
import { validateWebsiteCandidate, websiteDomain, type DomainOwner } from "./websiteValidation.ts";
import { sourceTypeRank, type SourceType } from "./sourceTypes.ts";
import { classifySourceType } from "./sources.ts";
import { currentFromHistory } from "./headcountDerived.ts";
import { restrictPatch, writesRounds, writesBios, writesBoard, writesHeadcount, writesCompetitorTier, writesFounderBackground, writesTags, writesEmployeeHistory, fieldOfColumn, withoutBio } from "./writeUnits.ts";

// Upper bounds on the additive list sections, so repeated runs can't grow
// them without limit. Entries already on file are never removed.
export const MAX_COMPETITORS = 8;
export const MAX_NEWS = 15;

/**
 * The bulk run's default confidence thresholds (MIN_PROFILE_CONFIDENCE /
 * MIN_FUNDING_CONFIDENCE). The check worker shows and writes with these too.
 */
export const BULK_THRESHOLDS = { minProfileConfidence: 40, minFundingConfidence: 60 };

let warnedNoEnrichedV2Column = false;

/** The date column takes a full date: "2020-07" becomes 2020-07-01 (precision month) and "2020" 2020-01-01 (year) — batch 9: "invalid input syntax for type date: "2020-07"" lost a round. */
export function roundDateForColumn(d: string | null | undefined): { date: string | null; precision: "month" | "year" | null } {
  if (!d) return { date: null, precision: null };
  if (/^\d{4}-\d{2}$/.test(d)) return { date: `${d}-01`, precision: "month" };
  if (/^\d{4}$/.test(d)) return { date: `${d}-01-01`, precision: "year" };
  return { date: d, precision: null };
}

export function bump(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

export function confidenceLabel(t: SourceType | undefined): "high" | "medium" | "low" {
  if (!t) return "low";
  const rank = sourceTypeRank(t);
  return rank >= sourceTypeRank("press_release") ? "high" : rank >= sourceTypeRank("news") ? "medium" : "low";
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export interface WriteContext {
  db: SupabaseClient;
  /** Print what would be written, write nothing. */
  dryRun: boolean;
  /** MODE=update: only what is new since the last run. */
  update: boolean;
  verbose: boolean;
  thresholds: { minProfileConfidence: number; minFundingConfidence: number };
  taxonomy: SectorTaxonomy;
  /** Who owns which website domain — keeps two startups off one site. */
  startupByDomain: Map<string, DomainOwner>;
  /** The pages this run read, so a later update skips them (bulk only). */
  seen?: { add(urls: string[]): void; save(): void } | null;
  /** enrichment_runs.run_id: every write is recorded in field_changes under it (runChanges.ts). */
  runId?: string | null;
  /**
   * The review fields open for writing (writeUnits.ts; the tracker is the gate — owner, 2026-11-05).
   * Given, only these fields are written — in a pilot and in a wide run alike. Not given (a dry-run
   * preview of everything), nothing may be written.
   */
  openFields?: readonly string[];
  /** A pilot: besides the fields, no tags, hints, domains, timestamps or score are written. */
  pilot?: boolean;
}

/** One field of a pilot: what is on file, what the run writes, and its source. */
/** A round's date as far as its source states it: a year-only round shows the year, not 1 January (owner, 2026-11-14: KrillTech's "2024-01-01"). */
export function dateByPrecision(date: string | null | undefined, precision: "day" | "month" | "year" | null | undefined): string {
  if (!date) return "no date";
  if (precision === "year") return `${date.slice(0, 4)} (year only)`;
  if (precision === "month") return `${date.slice(0, 7)} (month only)`;
  return date;
}

export interface PilotChange { /** The rule that made this value, when one did (ruleRegistry.ts). */ rule?: string; field: string; before: unknown; after: unknown; source_url: string | null; quote: string | null; quote_original?: string | null; quote_translated?: string | null; /** The structured value behind a report line, kept in the memory of verified sources (a round). */ payload?: unknown }

/** The run totals Stage 10 adds to (the bulk run's RunSummary has these). */
export interface WriteSummary {
  tally: { success: number; partial: number };
  droppedByReason: Map<string, number>;
  totalRoundsInserted: number;
  totalRoundsUpdated: number;
  totalFieldsPatched: number;
  totalNewsAdded: number;
  totalCompetitorsAdded: number;
}

export const newWriteSummary = (): WriteSummary => ({
  tally: { success: 0, partial: 0 }, droppedByReason: new Map(),
  totalRoundsInserted: 0, totalRoundsUpdated: 0, totalFieldsPatched: 0, totalNewsAdded: 0, totalCompetitorsAdded: 0,
});

/** What Stage 10 wrote — or, in a dry run, would write. */
export interface WriteOutcome {
  anyWrite: boolean;
  /** The startups columns changed, with their new values. */
  patch: Record<string, unknown>;
  roundInserts: CollectedCompany["plan"]["inserts"];
  roundUpdates: CollectedCompany["plan"]["updates"];
  headcountPoints: Array<{ date: string; count: number; pointType?: string; sourceUrl?: string; quote?: string; measure?: string; lowerBound?: boolean; countMax?: number }>;
  tags: string[];
  newsAdded: number;
  competitorsAdded: number;
  /** A pilot run: each field written (or, dry, that would be), before and after. */
  pilot?: PilotChange[];
}

let warnedNoHintsTable = false;

/** Stores this run's open hints and closes the ones a primary source confirmed (data_hints, migration 20261110000000). */
async function saveHints(db: SupabaseClient, startupId: string, collected: CollectedCompany, runId: string | null): Promise<void> {
  const now = new Date().toISOString();
  const row = (h: RoundHint, status: "open" | "confirmed", confirmedUrl: string | null) => ({
    startup_id: startupId, kind: "funding_round", hint_key: hintKey(h), status, confirmed_source_url: confirmedUrl,
    value: { round_type: h.round_type, amount_raised: h.amount_raised, announcement_date: h.announcement_date, lead_investor: h.lead_investor },
    source_url: h.source_url, last_seen_at: now, searched_at: now, run_id: runId,
  });
  const rows = [
    ...(collected.roundHints ?? []).map((h) => row(h, "open", null)),
    ...(collected.confirmedHints ?? []).map((h) => row(h, "confirmed", h.confirmed_source_url)),
  ];
  if (rows.length === 0) return;
  const { error } = await db.from("data_hints").upsert(rows, { onConflict: "startup_id,kind,hint_key" });
  if (error && !warnedNoHintsTable) {
    warnedNoHintsTable = true;
    console.warn(`    ⚠️  data_hints not saved (${error.message}) — apply migration 20261110000000.`);
  }
}

export async function writeCollected(
  row: V2StartupRow,
  collected: CollectedCompany,
  ctx: WriteContext,
  summary: WriteSummary,
): Promise<WriteOutcome> {
  const { db: supabase, dryRun: DRY_RUN, update: UPDATE, verbose: VERBOSE, thresholds: THRESHOLDS, taxonomy, startupByDomain, seen } = ctx;
  const runId = ctx.runId ?? null;
  // What this run wrote, so it can be undone by run_id (runChanges.ts).
  const recordChanges = async (rows: FieldChangeRow[]) => {
    if (rows.length === 0) return;
    const { error } = await supabase.from("field_changes").insert(rows);
    if (error) console.warn(`    ⚠️  field_changes insert failed (${rows.map((r) => r.field).join(", ")}): ${error.message}`);
  };
  const MIN_PROFILE_CONFIDENCE = THRESHOLDS.minProfileConfidence;
  const {
    profile, funding, market, allSources, sourceById, sourceTypeFor, sourceUrlFor,
    linkedinFounders, linkedinLeaders, existingRefs, validation, plan: fullPlan, cityConfidence, countryConfidence,
  } = collected;
  const OPEN = ctx.openFields;
  const PILOT = !!ctx.pilot;
  if (!DRY_RUN && !OPEN) throw new Error("writeCollected: a wet write needs the open fields (ctx.openFields) — the tracker is the gate.");
  // Rounds only when the rounds field is open (a held-back round is counted for the report).
  const roundsHeldBack = OPEN && !writesRounds(OPEN) ? fullPlan.inserts.length + fullPlan.updates.length : 0;
  const planned = OPEN && !writesRounds(OPEN) ? { ...fullPlan, inserts: [], updates: [] } : fullPlan;
  // A round on file is filled only with values that have evidence behind them (an amount, valuation, date, lead investor):
  // an investor list has none, so it is never written as a fill (pilot dry run 2026-11-08: "Swan's existing investors").
  // An acquisition is an exit, not a funding round (owner, round 10: ZestMoney "Acquired · DMI Finance" was a round row): it is taken out of the
  // rounds and shown as its own proposal (acquired by, date) for the owner's review; the company's status is not changed by the pipeline.
  // A round with no quote to stand on is not written (owner, round 10: Humi "Series A $10.9M · no date"): a round needs at least one evidence quote, and its amount its own.
  const evidencedInserts = planned.inserts.filter((r) => {
    const ev = roundFieldEvidence(r as never, funding.funding_rounds);
    const ok = ev.length > 0 && (r.amount_raised == null || ev.some((e) => e.field === "amount_raised"));
    if (!ok) { console.log(`    🚫  ${r.round_type} ${r.amount_raised != null ? `$${+(r.amount_raised / 1e6).toFixed(1)}M ` : ""}not written — no quote stands behind ${r.amount_raised != null ? "its amount" : "it"}.`); bump(summary.droppedByReason, "round_without_quote"); }
    return ok;
  });
  // Two inserts that are one raise (the same stage, or the same type and sum with one of them undated) are one row: the dated one, with what the other adds (owner, round 10:
  // Mintifi Series D $110M was written twice, once "no date").
  for (let i = evidencedInserts.length - 1; i > 0; i--) {
    const twin = evidencedInserts.slice(0, i).findIndex((o) => isSameRound(o, evidencedInserts[i]) || (normalizeRoundType(o.round_type) === normalizeRoundType(evidencedInserts[i].round_type) && o.amount_raised != null && evidencedInserts[i].amount_raised != null && Math.abs(o.amount_raised - evidencedInserts[i].amount_raised!) / o.amount_raised < 0.01));
    if (twin < 0) continue;
    const keep = evidencedInserts[twin], other = evidencedInserts[i];
    for (const k of Object.keys(other) as Array<keyof typeof other>) if (keep[k] == null || keep[k] === "") (keep as Record<string, unknown>)[k as string] = other[k];
    console.log(`    🧹  ${other.round_type} ${other.amount_raised ?? ""} listed twice in the plan — one row written.`);
    bump(summary.droppedByReason, "round_duplicate_in_plan");
    evidencedInserts.splice(i, 1);
  }
  const exitEvents = evidencedInserts.filter((r) => r.round_type === "Acquired");
  for (const r of exitEvents) { console.log(`    🏁  Acquisition is not a funding round — "${r.lead_investor ?? "buyer not named"}", ${r.announcement_date ?? "undated"}: shown as an acquired proposal, not written as a round.`); bump(summary.droppedByReason, "acquisition_not_a_round"); }
  const plan = {
    ...planned,
    inserts: evidencedInserts.filter((r) => r.round_type !== "Acquired"),
    updates: planned.updates.flatMap((u) => {
      const patch = evidencedFillPatch(u.patch as Record<string, unknown>, funding.funding_rounds);
      if (!patch) { bump(summary.droppedByReason, "round_fill_without_evidence"); return []; }
      return [{ ...u, patch } as typeof u];
    }),
  };
  // Bios (and the tags read off them) only when the bios field is open.
  const keepBio = <T extends Record<string, unknown>>(person: T): T => (!OPEN || writesBios(OPEN) ? person : withoutBio(person));

  // ── Stage 10: write ──────────────────────────────────────────────────────
  const patch: Record<string, unknown> = {};
  // A round's type stated by another source of the same event (gateLines `cited`): the source and quote the type's provenance rests on, by plan insert.
  const typeCites = new Map<unknown, { quote: string; source_url: string }>();
  const fieldWrites: Array<{ field: string; value: unknown; source_id: string; evidence_quote: string; source_type: SourceType }> = [];
  const provenance = (field: string, value: unknown, ev: { source_id: string; evidence_quote: string } | undefined) => {
    if (ev) fieldWrites.push({ field, value, source_id: ev.source_id, evidence_quote: ev.evidence_quote, source_type: sourceTypeFor(ev.source_id) ?? "model_inferred" });
  };
  /** Sets a patch key only when it actually changes what's on file. */
  const setIfChanged = (key: string, next: unknown, prev: unknown) => {
    if (next === null || next === undefined) return;
    if (Array.isArray(next) && next.length === 0) return;
    if (!sameJson(next, prev)) patch[key] = next;
  };

  // Overview
  if (validation.accepted.city && row.city == null && !meetsProfileThreshold(cityConfidence, THRESHOLDS)) {
    console.log(`    ℹ️   City "${validation.accepted.city}" withheld — its only evidence is a ${sourceTypeFor(profile.profile.city?.source_id) ?? "unknown"} source (confidence ${cityConfidence} < ${MIN_PROFILE_CONFIDENCE}).`);
    bump(summary.droppedByReason, "below_profile_confidence");
  }
  if (validation.accepted.city && meetsProfileThreshold(cityConfidence, THRESHOLDS) && row.city == null) {
    patch.city = validation.accepted.city;
    provenance("profile.city", validation.accepted.city, profile.profile.city);
  }
  if (validation.accepted.country && row.country == null && meetsProfileThreshold(countryConfidence, THRESHOLDS)) {
    patch.country = validation.accepted.country;
    provenance("profile.country", validation.accepted.country, profile.profile.country);
  } else if (validation.accepted.country && row.country != null && normalizeForMatch(row.country) !== normalizeForMatch(validation.accepted.country)) {
    // Existing value present -- issue 3's overwrite rule, not a plain fill.
    const decision = decideScalarWrite<string>(
      { value: row.country, provenance: row.is_manually_verified ? { source_type: "manual", is_manually_verified: true } : null },
      { value: validation.accepted.country, source_type: sourceTypeFor(profile.profile.country?.source_id) ?? "model_inferred", independentSourceCount: 1 },
    );
    if (decision.decision === "overwrite" && meetsProfileThreshold(countryConfidence, THRESHOLDS)) {
      patch.country = validation.accepted.country;
      provenance("profile.country", validation.accepted.country, profile.profile.country);
      console.log(`    ✏️   Overwriting country: ${decision.reason}`);
    } else if (decision.decision === "overwrite") {
      console.log(`    ⚠️  Country overwrite candidate outranked the existing source but confidence (${countryConfidence}) is below the threshold -- kept existing value.`);
    }
  }
  // A city with no country (a "PARIS, Oct. 15 /PRNewswire/" dateline): the
  // country is filled only when the city maps to exactly one country in
  // the curated city list — never for an ambiguous name.
  if (patch.city && !patch.country && row.country == null) {
    const countries = MAJOR_CITIES.get(String(patch.city).trim().toLowerCase());
    const fromQuote = countryFromLocationQuote(profile.profile.city?.evidence_quote, String(patch.city));
    if (fromQuote) {
      // "Poway, Calif.-based", "2970 Hørsholm Denmark": the city's own quote names the country.
      patch.country = fromQuote;
      provenance("profile.country", fromQuote, profile.profile.city);
      console.log(`    🧭  Country "${fromQuote}" read from the city's own evidence quote.`);
    } else if (countries && countries.size === 1) {
      patch.country = [...countries][0];
      // Derived from the city's own evidence: that quote is the source.
      provenance("profile.country", patch.country, profile.profile.city);
      console.log(`    🧭  Country "${patch.country}" derived from city "${patch.city}" (unambiguous in the city list).`);
    } else {
      console.log(`    ℹ️   City "${patch.city}" written without a country — no source states one and the city is not unambiguous.`);
    }
  }
  if (validation.accepted.founded_year && row.founded_year == null) {
    patch.founded_year = validation.accepted.founded_year;
    provenance("profile.founded_year", validation.accepted.founded_year, profile.profile.founded_year);
  }
  // Origin (lib/enrichment/origin.ts): filled once, at the same bar as the HQ country.
  const origin = profile.profile.founding_country;
  if (origin && row.founding_country == null
    && meetsProfileThreshold(computeFieldConfidence([{ source_type: sourceTypeFor(origin.source_id) ?? "model_inferred" }]), THRESHOLDS)) {
    patch.founding_country = origin.value;
    provenance("profile.founding_country", origin.value, origin);
  }
  // Offices the company's own site lists (owner, 2026-11-01): replaced as a
  // whole when this run read them — the site is their only source.
  const offices = profile.profile.offices ?? [];
  if (offices.length > 0) {
    patch.offices = offices.map((o) => ({ city: o.city, country: o.country ?? null, source_url: sourceUrlFor(o.source_id) }));
    patch.office_countries = [...new Set(offices.map((o) => o.country).filter((c): c is string => !!c))];
    provenance("profile.offices", patch.offices, offices[0]);
  }
  const rnd = profile.profile.israel_rnd_center;
  if (rnd?.value === true && row.israel_rnd_center == null
    && meetsProfileThreshold(computeFieldConfidence([{ source_type: sourceTypeFor(rnd.source_id) ?? "model_inferred" }]), THRESHOLDS)) {
    patch.israel_rnd_center = true;
    provenance("profile.israel_rnd_center", true, rnd);
  }
  // Texts were cleaned in the validation stage (collect.ts, checkNarratives).
  // A field listed in refresh_fields is written over (and leaves the list).
  const refresh = new Set(row.refresh_fields ?? []);
  const description = profile.profile.description;
  const valueProposition = profile.profile.value_proposition;
  // The evidence behind the v2 description, which the sector and the industry are derived from (review 7, 2026-11-09):
  // its sentences' sources and its own text. No such evidence, no source, no value.
  const sents = profile.profile.description_sentences ?? [];
  const descEvidence = sents.length && sents[0].source_ids[0] ? { source_id: sents[0].source_ids[0], evidence_quote: sents.map((x) => x.text).join(" ") } : undefined;
  if ((!row.description || refresh.has("description")) && description && description !== row.description) {
    patch.description = description;
    refresh.delete("description");
    provenance("profile.description", description, descEvidence);
  }
  // The extraction's value proposition is free text with no source of its own: with the v2 description it is not written.
  if (!descEvidence && (!row.value_proposition || refresh.has("value_proposition")) && valueProposition && valueProposition !== row.value_proposition) {
    patch.value_proposition = valueProposition;
    refresh.delete("value_proposition");
  }
  const industryValue = industryFromTaxonomy(profile.profile.industry, profile.profile.sector_name, taxonomy);
  if (!row.industry && industryValue && descEvidence) { patch.industry = industryValue; provenance("profile.industry", industryValue, descEvidence); }
  else if (!row.industry && industryValue) patch.industry = industryValue;   // no source: the guard below drops it
  if (!row.website && profile.profile.website) {
    const websiteResult = validateWebsiteCandidate(profile.profile.website.value, row.id, startupByDomain);
    if (websiteResult.website) {
      patch.website = websiteResult.website;
      provenance("profile.website", websiteResult.website, profile.profile.website);
    }
    if (websiteResult.rejectedReason) console.warn(`    ⚠️  Rejected website "${profile.profile.website.value}" — ${websiteResult.rejectedReason}${websiteResult.rejectedOwnerName ? ` (${websiteResult.rejectedOwnerName})` : ""}.`);
  }
  for (const key of ["linkedin_url", "facebook_url", "instagram_url"] as const) {
    const ev = profile.profile[key];
    if (!row[key] && ev) {
      patch[key] = ev.value;
      provenance(`profile.${key}`, ev.value, ev);
    }
  }

  if (!row.sector_id && profile.profile.sector_name) {
    const { data: sid } = await supabase.rpc("sector_id_by_name", { p_name: profile.profile.sector_name });
    if (sid) { patch.sector_id = sid; provenance("profile.sector_id", profile.profile.sector_name, descEvidence); }
  }
  // Sub-sector tags (startup_sub_sectors): additive across runs, like v1.
  const allProposed = [...new Set([
    ...(profile.profile.sub_sector_name ? [profile.profile.sub_sector_name] : []),
    ...(profile.profile.sub_sector_names ?? []),
  ])];
  // Tags are sub-sectors only: a parent category ("AI & ML", "Consumer & Media") proposed as a tag is not one (owner, round 9).
  const isGeneral = (t: string) => /\/\s*general$/i.test(t);
  const proposedTags = allProposed.filter((t) => taxonomy.subNames.includes(t) && !isGeneral(t));
  for (const t of allProposed.filter((t) => !taxonomy.subNames.includes(t))) {
    console.log(`    🏷️   Tag "${t}" dropped — it is a main sector, not a sub-sector; tags come only from the sub-sector list.`);
    bump(summary.droppedByReason, "tag_not_a_sub_sector");
  }
  for (const t of allProposed.filter((t) => taxonomy.subNames.includes(t) && isGeneral(t))) {
    console.log(`    🏷️   Tag "${t}" dropped — a "General" sub-sector says nothing about the company; it is a classification fallback, not a tag.`);
    bump(summary.droppedByReason, "tag_general");
  }
  const tagFilter = filterCrossSectorTags(
    proposedTags, profile.profile.sector_name, taxonomy,
    [profile.profile.description, profile.profile.value_proposition, profile.profile.industry, row.description].filter(Boolean).join(" "),
  );
  for (const t of tagFilter.dropped) {
    console.log(`    🏷️   Tag "${t}" dropped — it belongs to another sector and nothing in the description is about it.`);
    bump(summary.droppedByReason, "tag_outside_sector_unsupported");
  }
  // A tag needs a sentence of an allowed page that carries it (quoteFinder.ts supportedTags, owner 2026-11-08).
  const supported = supportedTags(tagFilter.kept, allSources.filter((x) => profileSourceAllowed(x, row.name)).map((x) => ({ id: x.source_id, content: x.content ?? "", url: x.url })));
  for (const t of supported.dropped) {
    console.log(`    🏷️   Tag "${t}" dropped — no sentence of an allowed page supports it.`);
    bump(summary.droppedByReason, "tag_unsupported");
  }
  const tagNames = supported.kept.map((k) => k.tag);
  // The sub-sector the sector was classified into is the first tag, on the evidence the sector stands on — the verified description (owner, round 10); never a "/ General".
  const mainSub = profile.profile.sub_sector_name;
  if (mainSub && !isGeneral(mainSub) && taxonomy.subNames.includes(mainSub) && !tagNames.includes(mainSub) && profile.profile.sector_name && (profile.profile.description_sentences?.length ?? 0) > 0) {
    tagNames.unshift(mainSub);
    console.log(`    🏷️   "${mainSub}" is the sector's own sub-sector: entered as the first tag, on the evidence of the verified description.`);
    bump(summary.droppedByReason, "tag_from_sector");
  }
  // Tags, with the fate of each (owner, 2026-11-15: five companies with a sector and no tags, nothing said why).
  console.log(`    🏷️   Tags: ${proposedTags.length ? `proposed ${proposedTags.join(", ")}` : "the classification proposed none (no sub-sector among the main answer and the other fields)"}; kept ${tagNames.length ? tagNames.join(", ") : "none"}${tagFilter.dropped.length ? `; other sector without support in the description: ${tagFilter.dropped.join(", ")}` : ""}${supported.dropped.length ? `; no sentence of an allowed page carries: ${supported.dropped.join(", ")}` : ""}.`);
  const tagSectorIds: string[] = [];
  for (const tagName of tagNames) {
    const { data: tagId } = await supabase.rpc("sector_id_by_name", { p_name: tagName });
    if (tagId) tagSectorIds.push(tagId as string);
  }

  // A purchase (owner, round 10): status acquired / majority_acquired, who bought, when (the date of the headline), and the name it trades under afterwards — from the company's
  // accepted news alone, only for a company still "active" on file, and only when the acquired field is open. Each value has its provenance row: the headline's page.
  // HOLD_STATUS_CHANGES=1 (owner, 2026-12-02): a status change is not written in this run; it is listed (ACQUISITION_AUDIT_FILE) for the owner's reading and stays a candidate. ACQUISITION_RULES=off switches the two rules
  // of acquisitionRules.ts (identity by domain, direction from a party's release) off, to compare with the gate's recordings.
  let acquisitionDetected = false;
  const auditAcquisition = (kind: string, who: string, date: string | null, url: string, quote: string, identity: string, direction: string, decision: string) => {
    if (!process.env.ACQUISITION_AUDIT_FILE) return;
    try {
      const q = (v: unknown) => { const t = v == null ? "" : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
      appendFileSync(process.env.ACQUISITION_AUDIT_FILE, [row.id, row.name, row.status ?? "", domainOf(row.website), kind, who, date ?? "", url, hostOf(url), quote.slice(0, 300), identity, direction, decision].map(q).join(",") + "\r\n");
    } catch { /* an audit is a convenience */ }
  };
  {
    const found = row.status === "active" || row.status == null
      ? claimFromEvents(market.news ?? []) ?? detectAcquisition((market.news ?? []).map((n) => ({ url: n.url, title: n.title, content: "", date: n.published_date ?? null })), row.name)
      : null;
    // A purchase the owner verified from a primary source stands in front of the news (acquisitionVerified.ts): the owner's datum is the claim, and what the news said is audited beside it.
    const verifiedAcq = row.status === "active" || row.status == null ? verifiedAcquisition(row.name) : null;
    if (verifiedAcq && found) auditAcquisition(found.status, found.acquirer, found.date, found.url, found.quote, "(the news' own value, replaced by the verified one)", "", "superseded by the owner's verified purchase");
    const hit = verifiedAcq
      ? { status: "acquired" as const, acquirer: verifiedAcq.acquirer, quote: verifiedAcq.quote ?? "", url: verifiedAcq.url, date: verifiedAcq.date }
      : found;
    if (hit) acquisitionDetected = true;
    const judged = hit && !verifiedAcq && process.env.ACQUISITION_RULES !== "off"
      ? judgeAcquisition({
        version: process.env.ACQUISITION_RULES === "v1" ? "v1" : "v2",
        agreeing: (market.news ?? []).filter((n) => n.url !== hit.url && (() => { const a = acquirerIn(n.title ?? "", row.name); return !!a && buyerKey(a.acquirer) === buyerKey(hit.acquirer); })()).map((n) => n.url),
        companyName: row.name, companyWebsite: row.website ?? null, foundedYear: row.founded_year ?? (profile.profile.founded_year as { value?: number } | undefined)?.value ?? null,
        acquirer: hit.acquirer, date: hit.date, url: hit.url, sourceType: allSources.find((x) => x.url === hit.url)?.source_type ?? null,
        text: (() => { const x = allSources.find((y) => y.url === hit.url); return `${x?.title ?? ""}\n${x?.content ?? ""}\n${hit.quote}`; })(),
        ownSiteText: allSources.filter((x) => x.source_type === "company_site").map((x) => x.content ?? "").join("\n").slice(0, 40_000),
      })
      : null;
    const heldWhy = !hit ? null : process.env.HOLD_STATUS_CHANGES === "1" ? "held in this run (HOLD_STATUS_CHANGES)" : verifiedAcq && !verifiedAcq.quote ? "verified by the owner, but the release's own words (the evidence quote) are not on file yet" : judged && !judged.accepted ? `held by the rules: ${judged.identity.verdict === "mismatch" ? `identity — ${judged.identity.how}` : `direction — ${judged.direction.how}`}` : null;
    if (hit) auditAcquisition(hit.status, hit.acquirer, hit.date, hit.url, hit.quote || "(no quote on file)", verifiedAcq ? `verified by the owner (${verifiedAcq.approved_on})${verifiedAcq.previous?.length ? `; before: ${verifiedAcq.previous.map((p) => `${p.acquirer} ${p.date}`).join(", ")}` : ""}` : judged ? `${judged.identity.verdict}: ${judged.identity.how}` : "(rules off)", verifiedAcq ? "party_release: the buyer's own press release" : judged ? `${judged.direction.verdict}: ${judged.direction.how}` : "(rules off)", heldWhy ?? "written");
    if (hit && heldWhy) console.log(`    ⏸️   Purchase by ${hit.acquirer} (${hit.date ?? "undated"}) not written — ${heldWhy}.`);
    if (hit && !heldWhy) {
      let src = allSources.find((x) => x.url === hit.url);
      if (!src) {
        src = { source_id: `A${allSources.length + 1}`, source_type: "news", url: hit.url, title: hit.quote, content: hit.quote, provider: "serper", query_label: "acquired_news" } as LabeledSource;
        allSources.push(src); sourceById.set(src.source_id, src);
      }
      const ev = { source_id: src.source_id, evidence_quote: hit.quote };
      patch.status = hit.status; provenance("status", hit.status, ev);
      patch.acquired_by = hit.acquirer; provenance("acquired_by", hit.acquirer, ev);
      if (hit.date) { patch.exit_date = hit.date; provenance("exit_date", hit.date, ev); }
      const descTexts = [profile.profile.description ?? "", ...(profile.profile.description_sentences ?? []).map((x) => x.text)];
      const brand = brandFromTexts(row.name, descTexts);
      if (brand) {
        const d = profile.profile.description_sentences?.find((x) => x.text.includes(brand));
        const dsrc = d?.source_ids?.[0] ? sourceById.get(d.source_ids[0]) : undefined;
        patch.brand_after_acquisition = brand;
        provenance("brand_after_acquisition", brand, { source_id: dsrc?.source_id ?? src.source_id, evidence_quote: d?.quote ?? d?.text ?? hit.quote });
      }
      console.log(`    🏁  ${hit.status === "acquired" ? "Acquired" : "Majority-acquired"} by ${hit.acquirer} (${hit.date ?? "undated"})${brand ? `; now ${brand}` : ""} — from "${hit.quote.slice(0, 80)}"`);
    }
  }

  // A closure (owner, batch 6): status = closed, the headline's date, the page and the headline as provenance — from the accepted news alone, only for a company still active, and never together with a purchase.
  {
    const newsArticles = (market.news ?? []).map((n) => ({ url: n.url, title: n.title, content: "", date: n.published_date ?? null }));
    const shut = (row.status === "active" || row.status == null) && !detectAcquisition(newsArticles, row.name) ? detectClosure(newsArticles, row.name) : null;
    if (shut) {
      let src = allSources.find((x) => x.url === shut.url);
      if (!src) {
        src = { source_id: `A${allSources.length + 1}`, source_type: "news", url: shut.url, title: shut.quote, content: shut.quote, provider: "serper", query_label: "closed_news" } as LabeledSource;
        allSources.push(src); sourceById.set(src.source_id, src);
      }
      const ev = { source_id: src.source_id, evidence_quote: shut.quote };
      if (process.env.HOLD_STATUS_CHANGES === "1") {
        auditAcquisition("closed", "", shut.date, shut.url, shut.quote, "", "", "held in this run (HOLD_STATUS_CHANGES)");
        console.log(`    ⏸️   Closure (${shut.date ?? "undated"}) not written — held in this run (HOLD_STATUS_CHANGES).`);
      } else {
        patch.status = "closed"; provenance("status", "closed", ev);
        if (shut.date) { patch.exit_date = shut.date; provenance("exit_date", shut.date, ev); }
        console.log(`    🏁  Closed (${shut.date ?? "undated"}) — from "${shut.quote.slice(0, 80)}"`);
        auditAcquisition("closed", "", shut.date, shut.url, shut.quote, "", "", "written");
      }
    }
  }

  // What the registers hold, as columns of their own (registerRecord.ts): never the headquarters, never the founding year.
  if (collected.registry) {
    const { record, sourceId, dateSourceId } = collected.registry;
    const ev = { source_id: sourceId, evidence_quote: record.primary.quote };
    patch.legal_name = record.legal_name; provenance("legal_name", record.legal_name, ev);
    patch.company_number = record.company_number; provenance("company_number", record.company_number, ev);
    patch.incorporation_jurisdiction = record.incorporation_jurisdiction; provenance("incorporation_jurisdiction", record.incorporation_jurisdiction, ev);
    if (record.registered_address) { patch.registered_address = record.registered_address; provenance("registered_address", record.registered_address, ev); }
    if (record.incorporation_date) { patch.incorporation_date = record.incorporation_date; provenance("incorporation_date", record.incorporation_date, { source_id: dateSourceId, evidence_quote: (record.dateFrom ?? record.primary).quote }); }
  }

  // Leadership & founders (additive merge, never destructive)
  const founderCandidates = cleanPeople(mergeFoundersByName(profile.profile.founders ?? []).map((f) => keepBio({
    name: f.name, title: founderTitleFromQuote(cleanFounderTitle(f.title, row.name), (f as { grounded_quote?: string }).grounded_quote), bio: f.bio, linkedin_url: f.linkedin_url?.value,
    had_prior_exit: f.had_prior_exit, elite_background: f.elite_background, notable_pedigree: f.notable_pedigree,
    ...(f.background?.length && (!OPEN || writesFounderBackground(OPEN)) ? { background: f.background } : {}),
  })));
  const cleanFounders = founderCandidates.filter(isFounderEntry);
  // A hired executive the model listed as a founder stays in leadership.
  const demotedFounders = founderCandidates.filter((f) => !isFounderEntry(f));
  for (const f of demotedFounders) {
    console.log(`    👤  ${f.name} ("${f.title}") is not stated to be a founder — kept in leadership only.`);
    bump(summary.droppedByReason, "founder_not_stated_as_founder");
  }
  const allFounderInputs = [...cleanFounders, ...linkedinFounders.map((f) => keepBio(f))];
  if (allFounderInputs.length > 0) {
    // mergePeople matches exact names; align LinkedIn names (accents,
    // middle names) to the spelling already in use before merging.
    const knownNames = [...(row.founders ?? []).map((f) => f?.name), ...cleanFounders.map((f) => f.name)].filter((n): n is string => !!n);
    const aligned = allFounderInputs.map((f) => ({ ...f, name: knownNames.find((n) => samePersonName(n, f.name)) ?? f.name }));
    // cleanPeople also folds duplicates already on file ("Mitch"/"Mitchell Stewart").
    // (A cleaned title can be null; the founders column takes it as is.)
    setIfChanged("founders", keepPlaceholderEntries(row.founders ?? [], cleanPeople(mergePeople(row.founders ?? [], aligned as NonNullable<V2StartupRow["founders"]>)), process.env.REMOVE_UNKNOWN_FOUNDERS === "1", (m) => console.log(`    🧹  ${m}`)), row.founders);
  }
  // LinkedIn links of the founders (owner, 2026-11-24): a link only, filed inside the founder's entry, with its own report line and provenance row; never a source of a field.
  const founderLinkRows: Array<{ name: string; url: string; source_url: string; quote: string }> = [];
  if (collected.personLinks?.length && (!OPEN || OPEN.includes("founder_linkedin"))) {
    const base = ((patch.founders ?? row.founders ?? []) as Array<{ name?: string; linkedin_url?: string | null }>);
    const { founders: next, attached } = attachFounderLinks(base, collected.personLinks!, cleanFounders.map((c) => c.name));   // only a founder this run verified (owner, 2026-11-27: Badi's Pablo)
    for (const { founder: f, link: l } of attached) founderLinkRows.push({ name: f.name ?? l.name, url: l.url, source_url: l.source_url, quote: l.quote });
    if (attached.length) patch.founders = next;
  }
  // The board is its own group and its own field (owner, 2026-11-09): carried through as group "board" (it was dropped here, so board
  // members were written as leaders with the role "Board member"), and written only when the board field is open.
  const boardOk = !OPEN || writesBoard(OPEN);
  // An executive role is written only when a source says it next to the person's name (owner, round 10: "Founder & CEO" on a quote that says "founder"; "CEO" on a page title).
  const roleEvidence = new Map<string, { url: string; quote: string }>();
  const roleSources = allSources.filter((x) => profileSourceAllowed(x, row.name));
  // (A collection stored by a user check keeps no page text: nothing can be checked there, so nothing is dropped.)
  const canCheckRoles = roleSources.some((x) => (x.content ?? "").length > 40);
  const leadersWithRole = (profile.leadership ?? []).filter((l) => {
    if (l.group === "board" || !canCheckRoles) return true;
    const ev = leaderRoleEvidence(l.name, l.role ?? "", roleSources);
    if (ev) { roleEvidence.set(l.name, ev); return true; }
    console.log(`    🚫  leader ${l.name} (${l.role}) not written — no source states the role next to the name`);
    bump(summary.droppedByReason, "leader_role_not_in_source");
    return false;
  });
  const cleanLeadership = cleanPeople(leadersWithRole.filter((l) => l.group !== "board" || boardOk).map((l) => keepBio({
    name: l.name, role: canonicalTitle(l.role), bio: l.bio, linkedin_url: l.linkedin_url?.value, joined_date: l.joined_date,
    had_prior_exit: l.had_prior_exit, elite_background: l.elite_background, notable_pedigree: l.notable_pedigree,
    ...(l.group === "board" ? { group: "board" as const } : {}),
  })));
  const allLeaderInputs = [
    ...cleanLeadership,
    ...linkedinLeaders.map((l) => keepBio({ ...l, role: l.role ?? "" })),
    ...demotedFounders.filter((f) => !cleanLeadership.some((l) => samePersonName(l.name, f.name)))
      .map((f) => keepBio({ name: f.name, role: f.title ?? "", bio: f.bio, linkedin_url: f.linkedin_url })),
  ];
  if (allLeaderInputs.length > 0) {
    const knownLeaderNames = [...(row.leadership ?? []).map((l) => l?.name), ...cleanLeadership.map((l) => l.name)].filter((n): n is string => !!n);
    const alignedLeaders = allLeaderInputs.map((l) => ({ ...l, name: knownLeaderNames.find((n) => samePersonName(n, l.name)) ?? l.name }));
    // An update that reads "X appointed CEO" keeps the previous CEO as
    // "Former CEO" instead of listing two current CEOs.
    let leadershipOnFile = row.leadership ?? [];
    if (UPDATE) {
      // The "appointed CEO" wording lives in the extraction's text, which is read here before the biography is cut from what is written (bios are off).
      const { leaders, retired } = retireReplacedExecutives(leadershipOnFile, (profile.leadership ?? []).filter((l) => l.group !== "board"));
      leadershipOnFile = leaders;
      for (const r of retired) console.log(`    👔  ${r} replaced by a newly announced leader — kept as "Former".`);
    }
    setIfChanged("leadership", keepPlaceholderEntries(leadershipOnFile, cleanPeople(mergePeople(leadershipOnFile, alignedLeaders)), process.env.REMOVE_UNKNOWN_FOUNDERS === "1", (m) => console.log(`    🧹  ${m}`)), row.leadership);
  }

  // Competitors & market (additive: entries on file are never removed)
  const crossLink = (website: string | undefined) => {
    const d = websiteDomain(website);
    const match = d ? startupByDomain.get(d) : undefined;
    return match && match.id !== row.id ? match.id : null;
  };
  // Contradictions already on file (written by earlier runs) are cleaned
  // with the same rules applied to new data — see reconcileOnFile().
  const reconciled = reconcileOnFile({
    companyName: row.name,
    foundedYear: (patch.founded_year as number | undefined) ?? row.founded_year,
    competitors: row.competitors ?? [],
    acquisitions: [...(row.acquisitions ?? []), ...market.acquisitions.map((a) => ({ company_name: a.company_name }))],
    news: row.news ?? [],
  });
  for (const note of reconciled.notes) {
    console.log(`    🧹  On file: ${note}`);
    bump(summary.droppedByReason, "on_file_contradiction_fixed");
  }
  const selfKey = normalizeForMatch(row.name);
  const acquisitionsOnFile = (row.acquisitions ?? []).filter((a) => !a?.company_name || normalizeForMatch(a.company_name) !== selfKey);
  // An explanation on file that names a data platform or says where it was read
  // (narrative.ts) is replaced by this run's own for the same competitor; with
  // none, it stays as stored (the site hides the offending part).
  // Each tier is written only when its own field is open in the tracker (owner, 2026-11-07).
  const marketCompetitors = OPEN ? market.competitors.filter((c) => writesCompetitorTier(OPEN, c.tier)) : market.competitors;
  const freshExplanation = new Map(marketCompetitors.map((c) => [normalizeForMatch(c.name), c.how_it_competes]));
  let staleExplanations = 0;
  // A competitor an earlier run wrote without a verified source is marked
  // unverified (scripts/clean_legacy_market_data.ts) and stays, labelled on
  // the site; when this run verifies the same competitor, its sourced entry
  // replaces the old one.
  const verifiedNow = new Set(marketCompetitors.map((c) => normalizeForMatch(c.name)));
  const replacedUnverified = (reconciled.competitors as NonNullable<V2StartupRow["competitors"]>).filter((c) => c?.unverified && verifiedNow.has(normalizeForMatch(c.name ?? ""))).length;
  if (replacedUnverified) console.log(`    ✅  ${replacedUnverified} unverified competitor(s) now verified by a primary source.`);
  const existingCompetitors = (reconciled.competitors as NonNullable<V2StartupRow["competitors"]>).filter((c) => !(c?.unverified && verifiedNow.has(normalizeForMatch(c.name ?? "")))).map((c) => {
    const opts = { selfName: row.name, subjectName: c?.name, isVerified: verifierFrom(collected.verifiedFacts ?? []) };
    if (!c?.how_it_competes || cleanNarrative(c.how_it_competes, opts) === c.how_it_competes) return c;
    const fresh = freshExplanation.get(normalizeForMatch(c.name ?? ""));
    if (fresh) return { ...c, how_it_competes: fresh };
    const cleaned = cleanNarrative(c.how_it_competes, opts);
    if (cleaned) return { ...c, how_it_competes: cleaned };
    staleExplanations++;
    return c;
  });
  if (staleExplanations === 0) refresh.delete("competitors");
  else refresh.add("competitors");
  const competitors = appendNew(
    existingCompetitors,
    marketCompetitors.map((c) => ({ name: c.name, website: c.website ?? null, how_it_competes: c.how_it_competes, startup_id: crossLink(c.website), source_url: sourceUrlFor(c.source_id), ...(c.tier === "market" ? { tier: "market" as const } : {}) })),
    (c) => normalizeForMatch(c.name ?? ""), MAX_COMPETITORS,
  );
  let competitorsAdded = competitors.length - existingCompetitors.length;
  // Each new competitor's provenance: the primary source that says they compete (competitorEvidence.ts).
  for (const c of marketCompetitors) {
    if (c.source_id && c.evidence_quote && competitors.some((x) => normalizeForMatch(x.name ?? "") === normalizeForMatch(c.name)) && !existingCompetitors.some((x) => normalizeForMatch(x?.name ?? "") === normalizeForMatch(c.name))) {
      provenance("market.competitors", c.name, { source_id: c.source_id, evidence_quote: c.evidence_quote });
    }
  }
  if (!sameJson(competitors, row.competitors ?? [])) patch.competitors = competitors;

  // Acquisitions & IP
  const acquisitions = appendNew(
    acquisitionsOnFile,
    market.acquisitions.map((a) => ({
      company_name: a.company_name, website: a.website ?? null, acquired_date: normalizeIsoDate(a.acquired_date) ?? a.acquired_date ?? null,
      amount: a.amount ?? null, description: a.description ?? null, acquired_startup_id: crossLink(a.website),
    })),
    (a) => normalizeForMatch(a.company_name ?? ""),
  );
  if (acquisitions.length !== (row.acquisitions?.length ?? 0)) patch.acquisitions = acquisitions;
  // Patents: the EPO register's list only (epoPatents.ts). When the register
  // was consulted, its list replaces what is on file — patents earlier runs
  // read off web pages included (1AHEAD's Snap patent, AS0001's gazette ones);
  // when it was not (no EPO keys, a common name), patents are left alone.
  if (collected.patentsFromRegister) {
    const registerPatents = market.patents.map((p) => ({ title: p.title, patent_number: p.patent_number ?? null, filing_date: p.filing_date ?? null, url: p.url ?? null, summary: null, source: "epo" }));
    if (!sameJson(registerPatents, row.patents ?? [])) patch.patents = registerPatents;
    // "0 patents" is a claim of absence a name search cannot prove (wet batch 1 wrote 0 for four companies, none in the numbered
    // report): a count is written when it is above zero, or replaces a count on file.
    const pc = market.patent_summary.patent_count;
    if (pc !== row.patent_count && !((pc === 0 || pc == null) && row.patent_count == null)) patch.patent_count = pc;
    // Fields were only ever read off pages.
    if (row.patent_fields?.length) patch.patent_fields = [];
    refresh.delete("patents");
  }
  // Every field marked for collecting again that this run rewrote has left the list.
  if (!sameJson([...refresh].sort(), [...(row.refresh_fields ?? [])].sort())) patch.refresh_fields = [...refresh];
  const techStack = [...new Set([...(row.tech_stack ?? []), ...(market.technology.tech_stack ?? [])])];
  if (techStack.length > (row.tech_stack?.length ?? 0)) patch.tech_stack = techStack;
  for (const key of ["github_url", "huggingface_url"] as const) {
    const ev = market.technology[key];
    if (!row[key] && ev) {
      patch[key] = ev.value;
      provenance(`technology.${key}`, ev.value, ev);
    }
  }

  // News: new articles appended (deduped by URL), newest first; each new
  // one gets its own og:image (v1's technique), never a guessed image.
  const existingNews = reconciled.news as NonNullable<V2StartupRow["news"]>;
  if (reconciled.notes.some((n) => n.startsWith("cleared news date"))) patch.news = existingNews;
  const existingNewsKeys = new Set(existingNews.map((n) => normalizeUrlForMatch(n.url ?? "")));
  // Not on file by address, and not another report of an event already on file (wet batch 1 left Business Wire's "$58M Series B"
  // on file; the next dry run offered Glilot's copy of the same news as new).
  const onFileUrl = market.news.filter((n) => existingNewsKeys.has(normalizeUrlForMatch(n.url)));
  const sameEventOnFile = market.news.filter((n) => !existingNewsKeys.has(normalizeUrlForMatch(n.url)) && existingNews.some((e) => sameNewsEvent({ title: n.title, published_date: n.published_date }, { title: e.title ?? "", published_date: e.published_date ?? null })));
  const freshNews = market.news.filter((n) => !onFileUrl.includes(n) && !sameEventOnFile.includes(n));
  if (onFileUrl.length || sameEventOnFile.length) console.log(`    📰  News found: ${market.news.length} — ${onFileUrl.length} already on file${sameEventOnFile.length ? `, ${sameEventOnFile.length} another report of an event on file (${sameEventOnFile.map((n) => `"${n.title.slice(0, 40)}"`).join(", ")})` : ""}; ${freshNews.length} new.`);
  let newsAdded = 0;
  if (freshNews.length > 0 && existingNews.length < MAX_NEWS) {
    const toAdd = freshNews.slice(0, MAX_NEWS - existingNews.length);
    const withImages = await Promise.all(toAdd.map(async (n) => ({
      title: n.title, url: stripTrackingParams(n.url), source: n.source ?? null,
      // An article dated before the company existed is a wrong date, not
      // a time-travelling article — the date is dropped, the article kept.
      published_date: (() => {
        const d = normalizeIsoDate(n.published_date);
        const founded = (patch.founded_year as number | undefined) ?? row.founded_year;
        return d && founded && Number(d.slice(0, 4)) < founded - 1 ? null : d;
      })(),
      summary: n.summary ?? null,
      image_url: (await fetchArticleOgImage(n.url)) ?? n.image_url ?? null,
    })));
    newsAdded = withImages.length;
    patch.news = [...existingNews, ...withImages].sort((a, b) => (b.published_date ?? "").localeCompare(a.published_date ?? ""));
  }

  // Funding & valuation (dated series: appended, deduped)
  const arr = appendDatedFigures(
    row.arr_milestones ?? [],
    funding.arr_milestones.map((m) => ({ arr: m.arr, date: normalizeIsoDate(m.date) ?? m.date ?? "unknown", source: sourceUrlFor(m.source_id), confidence: confidenceLabel(sourceTypeFor(m.source_id)) })),
    (m) => m.arr,
  );
  if (arr.length > (row.arr_milestones?.length ?? 0)) {
    patch.arr_milestones = arr;
    const onFile = new Set((row.arr_milestones ?? []).map((m) => m.arr));
    for (const m of funding.arr_milestones) if (!onFile.has(m.arr) && arr.some((a) => a.arr === m.arr)) provenance("funding.arr_milestones", m.arr, m);
  }
  const valuations = appendDatedFigures(
    row.valuation_benchmarks ?? [],
    funding.valuation_benchmarks.map((v) => ({ valuation: v.valuation, date: normalizeIsoDate(v.date) ?? v.date ?? null, source: sourceUrlFor(v.source_id), is_estimated: v.is_estimated ?? null })),
    (v) => v.valuation,
  );
  if (valuations.length > (row.valuation_benchmarks?.length ?? 0)) {
    patch.valuation_benchmarks = valuations;
    const onFile = new Set((row.valuation_benchmarks ?? []).map((v) => v.valuation));
    for (const v of funding.valuation_benchmarks) if (!onFile.has(v.valuation) && valuations.some((x) => x.valuation === v.valuation)) provenance("funding.valuation_benchmarks", v.valuation, v);
  }
  if (!row.revenue_estimate && funding.revenue_estimate) {
    const re = funding.revenue_estimate;
    patch.revenue_estimate = {
      range_low: re.range_low ?? null, range_high: re.range_high ?? null, as_of_date: normalizeIsoDate(re.as_of_date) ?? re.as_of_date ?? null,
      source: sourceUrlFor(re.source_id), confidence: confidenceLabel(sourceTypeFor(re.source_id)),
    };
    if (re.source_id && re.evidence_quote) provenance("funding.revenue_estimate", { range_low: re.range_low ?? null, range_high: re.range_high ?? null }, { source_id: re.source_id, evidence_quote: re.evidence_quote });
  }
  // NEVER defaults to true when the model omitted it -- null is "unknown".
  // A handful of new articles can't judge whether the whole history is known.
  if (!UPDATE && funding.funding_history_complete !== null && funding.funding_history_complete !== row.funding_history_complete) {
    patch.funding_history_complete = funding.funding_history_complete;
  }

  // Talent & growth: headcount (issue 6's guard + validation's outlier check)
  const totalRaisedEstimate = computeTotalRaised([...existingRefs, ...fullPlan.inserts]);
  const headcountPoints: Array<{ date: string; count: number; pointType?: string; sourceUrl?: string; quote?: string; measure?: string; lowerBound?: boolean; countMax?: number }> = [];
  for (const h of extractionPoints(profile.metrics.headcount_history, sourceById, row.name)) {
    const date = normalizeIsoDate(h.date);
    if (date && h.employee_count > 0 && !headcountPoints.some((p) => p.date === date && p.pointType === h.point_type)) headcountPoints.push({ date, count: h.employee_count, pointType: h.point_type ?? "press_reported", sourceUrl: sourceById.get(h.source_id)?.url, quote: h.evidence_quote, lowerBound: h.lower_bound });
  }
  for (const h of profile.metrics.headcount_history ?? []) if (!extractionPoints([h], sourceById, row.name).length) bump(summary.droppedByReason, "headcount_point_not_usable");
  // Points from the registers, plans and archived pages (headcountHistory.ts), screened like the rest.
  for (const x of collected.headcountExtra ?? []) {
    if (!headcountPoints.some((p) => p.date === x.date && p.pointType === x.type)) headcountPoints.push({ date: x.date, count: x.value, countMax: x.valueMax, pointType: x.type, sourceUrl: x.sourceUrl, quote: x.quote, measure: x.measure, lowerBound: x.lowerBound });
  }
  const acceptedHeadcount = validation.accepted.employee_count;
  if (acceptedHeadcount != null && profile.metrics.employee_count) {
    const candidate: CandidateValue<number> = {
      value: acceptedHeadcount,
      source_type: sourceTypeFor(profile.metrics.employee_count.source_id) ?? "model_inferred",
      independentSourceCount: 1,
    };
    const headcountDecision = decideHeadcountUpdate(row.employee_count, candidate);
    if (headcountDecision.writeEmployeeCount) {
      // The count is not written from here: it is derived from the history below (headcountDerived.ts).
      // A figure that is really an old article's dated count (e.g. "the
      // 45-person startup" in a 2023 Series A story) is recorded at that
      // date only — never re-stamped as today's headcount.
      const today = new Date().toISOString().slice(0, 10);
      const staleDuplicate = headcountPoints.some((p) => p.count === candidate.value && (Date.now() - new Date(p.date).getTime()) / 86_400_000 > 180);
      if (!staleDuplicate && !headcountPoints.some((p) => p.date === today)) headcountPoints.push({ date: today, count: candidate.value, pointType: headcountDecision.pointType, sourceUrl: sourceById.get(profile.metrics.employee_count.source_id)?.url, quote: profile.metrics.employee_count.evidence_quote });
    } else {
      console.log(`    ⚠️  Headcount change rejected (point_type=${headcountDecision.pointType}): ${row.employee_count} -> ${candidate.value} not strongly enough evidenced.`);
    }
  }
  // Series sanity: a point implausible for this company's size and funding
  // (the 70,000-employee Gladia point) never reaches the growth chart.
  const reference = acceptedHeadcount ?? row.employee_count;
  const foundedForChecks = validation.accepted.founded_year ?? row.founded_year ?? null;
  for (let i = headcountPoints.length - 1; i >= 0; i--) {
    const p = headcountPoints[i];
    const outlier = checkHeadcountOutlier(p.count, totalRaisedEstimate, foundedForChecks);
    // Only the upward direction: real companies grow 50x over a decade,
    // but one that is 10x smaller today than at a past point is a bad point.
    const offScale = reference != null && reference > 0 && p.count > reference * 10;
    if (outlier || offScale) {
      console.log(`    ⚠️  Headcount point ${p.count}@${p.date} dropped — ${outlier ? outlier.message : `inconsistent with the current ${reference}`}.`);
      bump(summary.droppedByReason, "headcount_point_outlier");
      headcountPoints.splice(i, 1);
    }
  }
  // No source, no value: a point without the address it was read from is not written (a point of the run's own register/archive collectors carries one too).
  for (let i = headcountPoints.length - 1; i >= 0; i--) {
    if (!headcountPoints[i].sourceUrl) {
      console.log(`    ⚠️  Headcount point ${headcountPoints[i].count}@${headcountPoints[i].date} dropped — no source address.`);
      bump(summary.droppedByReason, "headcount_point_no_source");
      headcountPoints.splice(i, 1);
    }
  }
  // Jumps and repeats within the series (headcountHistory.ts): what is dropped here is named; two points that
  // contradict each other in one month stay, both, with their types.
  {
    const asPoint = (hp: (typeof headcountPoints)[number]): HistoryPoint => ({ date: hp.date, value: hp.count, valueMax: hp.countMax, lowerBound: hp.lowerBound, type: (hp.pointType ?? "observed") as HistoryPoint["type"], sourceUrl: hp.sourceUrl ?? "", quote: hp.quote, measure: hp.measure });
    const screened = screenPoints(headcountPoints.map(asPoint), { totalRaisedUsd: totalRaisedEstimate, foundedYear: foundedForChecks });
    for (const d of screened.dropped) {
      const i = headcountPoints.findIndex((hp) => hp.date === d.point.date && hp.count === d.point.value && (hp.pointType ?? "observed") === d.point.type);
      if (i >= 0) { console.log(`    ⚠️  Headcount point ${d.point.value}@${d.point.date} (${d.point.type}) dropped — ${d.why}.`); bump(summary.droppedByReason, `headcount_point_${d.why}`); headcountPoints.splice(i, 1); }
    }
    for (const c of screened.conflicts) console.log(`    ℹ️  Headcount points disagree in one month: ${c.a.value} (${c.a.type}) and ${c.b.value} (${c.b.type}) @ ${c.a.date.slice(0, 7)} — both kept.`);
  }
  // The same check on points already on file — an earlier run wrote
  // Gladia's 70,000 point; it shouldn't stay on the growth chart forever.
  const finalHeadcount = (patch.employee_count as number | undefined) ?? row.employee_count;
  // REGRESSION=1 runs as if nothing were on file (bulk_enrich_v2.ts).
  const { data: hcOnFile } = process.env.REGRESSION === "1" ? { data: [] as Array<{ id: string; employee_count: number; snapshot_date: string }> } : await supabase.from("headcount_history").select("id, employee_count, snapshot_date").eq("startup_id", row.id);
  const badHeadcountOnFile = ((hcOnFile ?? []) as Array<{ id: string; employee_count: number; snapshot_date: string }>).filter((h) =>
    (!OPEN || writesHeadcount(OPEN)) && !!checkHeadcountOutlier(h.employee_count, totalRaisedEstimate, foundedForChecks) || (finalHeadcount != null && finalHeadcount > 0 && h.employee_count > finalHeadcount * 10),
  );
  for (const h of badHeadcountOnFile) {
    console.log(`    🧹  On file: headcount point ${h.employee_count}@${h.snapshot_date} is implausible next to ${finalHeadcount ?? "the funding"} — ${DRY_RUN ? "would remove" : "removing"}.`);
    bump(summary.droppedByReason, "on_file_contradiction_fixed");
  }

  let headcountLowerBoundNow = false;
  // The current headcount and its range come from the history (owner, 2026-11-12): the latest point when it is from the last 24 months,
  // the bracket of that number ("75+" by its lower bound). No separate source.
  {
    const cur = currentFromHistory(headcountPoints.map((p) => ({ date: p.date, count: p.count, lowerBound: p.lowerBound, countMax: p.countMax })));
    if (cur) {
      headcountLowerBoundNow = cur.lowerBound;
      setIfChanged("employee_count", cur.count, row.employee_count);
      // A count of people shown on a page ("observed", a lower bound) gives no range with a ceiling (owner, batch 7: Sycamore, "5 people" → 1-10).
      const fromObserved = cur.lowerBound && headcountPoints.find((p) => p.date === cur.date && p.count === cur.count)?.pointType === "observed";
      // A lower bound ("150+") has no ceiling and may be over the range's: no range is derived from it, except the open top range (owner, batch 8).
      if (!fromObserved && !(cur.lowerBound && cur.range !== "10001+")) setIfChanged("employee_range", cur.range, row.employee_range);
      const from = headcountPoints.find((p) => p.date === cur.date && p.count === cur.count);
      let sid = from?.sourceUrl ? [...sourceById.entries()].find(([, x]) => x.url === from.sourceUrl)?.[0] : undefined;
      // A register, a plan or an archived copy is not among the pages read: it is registered as a source of its own, with the point's quote.
      if (!sid && from?.sourceUrl) {
        sid = "HC1";
        let host = ""; try { host = new URL(/^https?:/.test(row.website ?? "") ? row.website! : `https://${row.website}`).hostname.replace(/^www\./, ""); } catch { /* no site */ }
        sourceById.set(sid, { source_id: sid, url: from.sourceUrl, content: from.quote ?? "", provider: "serper", query_label: "headcount_history", source_type: classifySourceType(from.sourceUrl, host || null) } as never);
      }
      if (sid && from?.quote) { provenance("metrics.employee_count", cur.count, { source_id: sid, evidence_quote: from.quote }); provenance("metrics.employee_range", cur.range, { source_id: sid, evidence_quote: from.quote }); }
    }
  }
  if (profile.metrics.growth_trend) setIfChanged("growth_trend", profile.metrics.growth_trend, row.growth_trend);

  // ── The tracker is the gate (owner, 2026-11-05) ──
  // Only the open fields (the core fields, tiers.ts; the old tracker is cancelled) are written — in a pilot and in a
  // wide run alike, PHASE1_PASSED or not. What is held back is named in the report. A pilot also
  // writes no tags, hints, domains, timestamps or score.
  const reportLines: PilotChange[] = [];
  if (OPEN) {
    const cut = restrictPatch(patch, OPEN);
    for (const k of Object.keys(patch)) delete patch[k];
    Object.assign(patch, cut.patch);
    for (let i = fieldWrites.length - 1; i >= 0; i--) {
      if (!(fieldWrites[i].field.replace(/^(profile|metrics|market)\./, "") in patch)) fieldWrites.splice(i, 1);
    }
    if (!writesEmployeeHistory(OPEN)) headcountPoints.length = 0;
    if (!patch.news) newsAdded = 0;
    if (!patch.competitors) competitorsAdded = 0;
    if (!writesTags(OPEN)) tagSectorIds.length = 0;
    const notOpen = [...new Set(cut.heldBack.map((c) => fieldOfColumn(c)).filter((f): f is string => !!f))];
    const untracked = cut.heldBack.filter((c) => !fieldOfColumn(c));
    if (notOpen.length || roundsHeldBack || untracked.length) {
      console.log(`    ⏸️   held back — field not open: ${[...notOpen, ...(roundsHeldBack ? [`round (${roundsHeldBack})`] : [])].join(", ") || "—"}${untracked.length ? ` · not in the review: ${untracked.join(", ")}` : ""}`);
    }
    // One line per value written (or, dry, that would be).
    const rowOf = row as unknown as Record<string, unknown>;
    const newOf = <T,>(next: unknown, prev: unknown, same: (a: T, b: T) => boolean): T[] =>
      ((next ?? []) as T[]).filter((n) => !((prev ?? []) as T[]).some((p) => p && same(p, n)));
    // A leader's LinkedIn link is a candidate value (candidate_values), not a column.
    for (const l of collected.personLinks ?? []) if (l.kind === "leader") reportLines.push({ field: "leader_linkedin", before: null, after: `${l.name} — ${l.url}`, source_url: l.source_url, quote: l.quote });
    for (const k of Object.keys(patch)) {
      const fw = fieldWrites.find((w) => w.field.replace(/^(profile|metrics|market)\./, "") === k);
      const one = (field: string, after: string, source_url: string | null, quote: string | null = null) => reportLines.push({ field, before: null, after, source_url, quote });
      if (k === "news") {
        for (const n of newOf<{ url?: string; title: string; title_original?: string; published_date?: string | null }>(patch.news, rowOf.news, (a, b) => a.url === b.url)) one("news", `${n.published_date || "no date"} — ${n.title}`, n.url ?? null, n.title_original ?? null);
      } else if (k === "founders") {
        for (const f of newOf<{ name: string; title?: string | null; bio?: string | null }>(patch.founders, rowOf.founders, (a, b) => samePersonName(a.name ?? "", b.name))) {
          const grounded = (profile.profile.founders ?? []).find((g) => samePersonName(g.name, f.name)) as { grounded_url?: string | null; grounded_quote?: string } | undefined;
          one("founder", `${f.name}${f.title ? ` — ${f.title}` : ""}`, grounded?.grounded_url ?? null, grounded?.grounded_quote ?? null);
          if (f.bio) one("founder_bio", `${f.name}: ${f.bio}`, grounded?.grounded_url ?? null);
        }
        for (const l of founderLinkRows) one("founder_linkedin", `${l.name} — ${l.url}`, l.source_url, l.quote);
        for (const f of (patch.founders ?? []) as Array<{ name: string; background?: Array<{ kind: string; organization: string; role?: string; source_id: string; evidence_quote: string }> }>) {
          const filed = ((rowOf.founders ?? []) as Array<{ name?: string; background?: Array<{ kind: string; organization: string }> }>).find((x) => samePersonName(x.name ?? "", f.name))?.background ?? [];
          for (const b of f.background ?? []) {
            if (filed.some((h) => h.kind === b.kind && h.organization.toLowerCase() === b.organization.toLowerCase())) continue;
            one("founder_background", `${f.name}: ${b.kind.replace("_", " ")} — ${b.organization}${b.role ? `, ${b.role}` : ""}`, sourceById.get(b.source_id)?.url ?? null, b.evidence_quote);
          }
        }
      } else if (k === "leadership") {
        for (const l of newOf<{ name: string; role?: string | null; group?: string | null; bio?: string | null }>(patch.leadership, rowOf.leadership, (a, b) => samePersonName(a.name ?? "", b.name))) {
          // The page that names the person: the bio's allowed source, else the first allowed page that does (so the value has a source on file).
          const roleEv = [...roleEvidence].find(([n]) => samePersonName(n, l.name))?.[1];
          const ids = (profile.leadership ?? []).find((x) => samePersonName(x.name, l.name))?.bio_source_ids;
          const src = (roleEv ? allSources.find((x) => x.url === roleEv.url) : undefined) ?? ((ids ?? []).map((id) => sourceById.get(id)).find((x) => x && profileSourceAllowed(x, row.name)))
            ?? allSources.find((x) => profileSourceAllowed(x, row.name) && `${x.title ?? ""} ${x.content ?? ""}`.toLowerCase().includes((l.name.trim().split(/\s+/).pop() ?? l.name).toLowerCase()));
          const last = (l.name.trim().split(/\s+/).pop() ?? l.name).toLowerCase();
          const quote = roleEv ? roleEv.quote : src ? (`${src.title ?? ""}. ${src.content ?? ""}`.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).find((sen) => sen.length <= 300 && sen.toLowerCase().includes(last)) ?? null) : null;
          // The board is its own group, never a leader (owner, 2026-11-09): reported, marked and verified as "board".
          one((l as { group?: string | null }).group === "board" ? "board" : "leader", `${l.name} — ${l.role ?? ""}${l.bio ? ` · ${l.bio}` : ""}`, src?.url ?? null, quote);
        }
      } else if (k === "competitors") {
        for (const c of newOf<{ name: string; source_url?: string | null; tier?: string }>(patch.competitors, rowOf.competitors, (a, b) => normalizeForMatch(a.name ?? "") === normalizeForMatch(b.name))) {
          // The sentence that says they compete, shown beside the name (wet batch 3: "Blu by BCA: Superbank" could not be judged without it).
          const said = market.competitors.find((x) => normalizeForMatch(x.name ?? "") === normalizeForMatch(c.name));
          one(c.tier === "market" ? "competitor_market" : "competitor_declared", c.name, c.source_url ?? (said?.source_id ? sourceById.get(said.source_id)?.url ?? null : null), said?.evidence_quote ?? null);
        }
      } else if (k === "patents") {
        for (const pt of newOf<{ patent_number?: string | null; title: string; url?: string | null }>(patch.patents, rowOf.patents, (a, b) => a.patent_number === b.patent_number)) one("patent", `${pt.patent_number ?? ""} ${pt.title}`.trim(), pt.url ?? null);
      } else if (k === "offices") {
        for (const o of newOf<{ city: string; country?: string | null; source_url?: string | null }>(patch.offices, rowOf.offices, (a, b) => a.city === b.city && (a.country ?? null) === (b.country ?? null))) one("office", [o.city, o.country].filter(Boolean).join(", "), o.source_url ?? null, (profile.profile.offices ?? []).find((x) => x.city === o.city)?.evidence_quote ?? null);
      } else if (k === "office_countries" || k === "patent_count" || k === "patent_fields") {
        // Derived from offices / patents: written beside them, not a value of their own.
      } else {
        const sourceUrl = fw ? sourceById.get(fw.source_id)?.url ?? null : null;
        // No source, no value (owner, 2026-11-09, review 7: a sector shown with "—" was written 12 times): a value with no
        // source on file is not written, whatever the field.
        if (!sourceUrl) {
          console.log(`    🚫  ${fieldOfColumn(k) ?? k} not written — no source on file for "${String(patch[k]).slice(0, 60)}".`);
          bump(summary.droppedByReason, "no_source_no_value");
          delete patch[k];
          for (let i = fieldWrites.length - 1; i >= 0; i--) if (fieldWrites[i].field.replace(/^(profile|metrics|market)\./, "") === k) fieldWrites.splice(i, 1);
          continue;
        }
        // A sector is shown by its name, not by the id the column holds, and once: the industry column carries the parent sector (one report line for both).
        if (k === "industry" && "sector_id" in patch) continue;
        const shown = k === "sector_id" ? `${profile.profile.sector_name ?? patch[k]}${patch.industry && patch.industry !== profile.profile.sector_name ? ` (industry: ${patch.industry})` : ""}` : k === "employee_count" && headcountLowerBoundNow ? `${patch[k]}+` : patch[k];
        reportLines.push({ field: fieldOfColumn(k) ?? k, before: rowOf[k] ?? null, after: shown, source_url: sourceUrl, quote: fw?.evidence_quote ?? null });
      }
    }
    for (const r of plan.inserts) {
      const amount = r.amount_raised == null ? "amount not disclosed" : `$${+(r.amount_raised / 1e6).toFixed(2)}M`;
      // The quote that states the amount, so the report (and report_lint) can see the figure and its unit in the source's own words (owner, round 10: Hydrostor "$25M" against "$250 million").
      const amountEvidence = roundFieldEvidence(r as never, funding.funding_rounds).find((e) => e.field === "amount_raised");
      reportLines.push({ field: "round", before: null, after: `${r.round_type} ${amount} · ${dateByPrecision(r.announcement_date, r.announcement_date_precision)}${r.lead_investor ? ` · lead ${r.lead_investor}` : ""}`, source_url: r.source_url ?? null, quote: amountEvidence?.evidence_quote ?? null,
        payload: { round: r, evidence: roundFieldEvidence(r as never, funding.funding_rounds).map((e) => ({ field: e.field, value: e.value, source_url: sourceById.get(e.source_id)?.url ?? null, quote: e.evidence_quote })) } });
    }
    if (collected.websiteProposal) reportLines.push({ field: "website_proposal", before: collected.websiteProposal.from, after: `website = ${collected.websiteProposal.to} — the address on file is another business or unreadable; for review, not applied`, source_url: collected.websiteProposal.to, quote: collected.websiteProposal.reason });
    const renamedTo = (profile.profile as { rebrand_to?: string }).rebrand_to;
    if (renamedTo && acquisitionDetected) console.log(`    ℹ️   "${renamedTo}" is not proposed as a new name: the company was bought (owner, 2026-12-02: Codecov / Sentry), a purchase is not a rename.`);
    if (renamedTo && !acquisitionDetected) reportLines.push({ field: "name_proposal", before: row.name, after: `name = "${renamedTo}", former_names += "${row.name}" — the same company renamed; for review, not applied`, source_url: row.website ? (/^https?:/.test(row.website) ? row.website : `https://${row.website}`) : null, quote: null });
    for (const u of plan.updates) {
      // A filled round field shows the source of the evidence it was filled from (it had "no source" in the report; the provenance row had it all along).
      const ev = roundFieldEvidence(u.patch, funding.funding_rounds)[0];
      reportLines.push({ field: "round", before: "(on file)", after: `${u.round_type} filled: ${JSON.stringify(u.patch)}`, source_url: ev ? sourceById.get(ev.source_id)?.url ?? null : null, quote: ev?.evidence_quote ?? null });
    }
    // A quote that stands in the machine translation of a page says so (translate.ts).
    // Both quotes of a value (owner, round 10): the page's own words and, when the page was translated, the English it was verified against.
    for (const l of reportLines) {
      if (!l.quote || !l.source_url) continue;
      const src = allSources.find((x) => x.url === l.source_url);
      const pair = quotePair(l.quote, src);
      l.quote_original = pair.original; l.quote_translated = pair.translated;
      l.quote = markTranslatedQuote(l.quote, src);
    }
    // A description that is a verified "what" only is reported apart, so the coverage tells complete from what-only (owner, 2026-11-14).
    if (profile.profile.description_complete === false) for (const l of reportLines) if (l.field === "description") l.field = "description_what_only";
    // Tags (sub-sector tags): one line, with the sentence of an allowed page that carries the first (they were never in the report: "tags 0").
    if (tagSectorIds.length > 0) {
      // A tag from the sector's own sub-sector stands on the verified description: its source and sentence are the tag's (a tag with no source was a lint error).
      const ds = profile.profile.description_sentences?.[0];
      const dsUrl = ds ? sourceById.get(ds.source_ids?.[0] ?? "")?.url ?? null : null;
      reportLines.push({ field: "tags", before: null, after: tagNames.join(", "), source_url: sourceById.get(supported.kept[0]?.id ?? "")?.url ?? dsUrl, quote: supported.kept[0]?.quote ?? ds?.quote ?? null });
    }
    else if (tagNames.length > 0) console.log(`    ⏸️   tags held back — field not open: ${tagNames.join(", ")}`);
    for (const h of headcountPoints) reportLines.push({ field: "headcount_history", before: null, after: `${h.count}${h.lowerBound ? "+" : ""} on ${h.date} (${h.pointType ?? "observed"}${h.lowerBound ? ", lower bound" : ""})`, source_url: h.sourceUrl ?? null, quote: h.quote ?? null });
    // The report's rules are the write's rules (owner, batch 6): what they drop is not written, what they change is written as changed.
    {
      const g = gateLines(reportLines as never, row.name, new Date().toISOString().slice(0, 10), { domain: row.website });
      // WRITE_LOCK=<csv> (owner, 2026-12-02): the locked list. Only a value the approved preview report holds (company_id, field, after) is written; any other is held back, listed, and never silent.
      for (const i of lockedOutLines(row.id, reportLines.map((l) => ({ field: l.field, after: l.after })))) { g.drop.add(i); const l = reportLines[i]; console.log(`    🔒  not in the locked list, not written: ${l.field}: ${(typeof l.after === "string" ? l.after : JSON.stringify(l.after)).slice(0, 90)}`); }
      const insertLines = reportLines.map((l, i) => ({ l, i })).filter(({ l }) => l.field === "round" && l.before === null);
      const cannotHold: string[] = [];
      const dropInserts = new Set<number>();
      for (const i of g.drop) {
        const l = reportLines[i];
        const text = typeof l.after === "string" ? l.after : JSON.stringify(l.after);
        if (l.field === "news") { patch.news = ((patch.news ?? []) as Array<{ url?: string }>).filter((n) => n.url !== l.source_url); if (!(patch.news as unknown[]).length) { delete patch.news; newsAdded = 0; } }
        else if (l.field === "patent") {
          const num = text.split(/\s+/)[0];
          patch.patents = ((patch.patents ?? []) as Array<{ patent_number?: string | null }>).filter((p) => p.patent_number !== num);
          if (!(patch.patents as unknown[]).length) delete patch.patents;
          if ("patent_count" in patch) patch.patent_count = ((patch.patents ?? []) as unknown[]).length || (row.patent_count ?? null);
        }
        else if (l.field === "round" && l.before === null) { const k = insertLines.findIndex((x) => x.i === i); if (k >= 0) dropInserts.add(k); }
        else if (l.field === "founder" || l.field === "leader" || l.field === "board") {
          const name = text.split(" — ")[0];
          for (const key of ["founders", "leadership"]) if (Array.isArray(patch[key])) patch[key] = (patch[key] as Array<{ name?: string }>).filter((p) => !samePersonName(p.name ?? "", name));
        }
        else if (l.field === "office") pruneOfficeFromPatch(patch, text);
        else if (l.field === "competitor_declared" || l.field === "competitor_market") patch.competitors = ((patch.competitors ?? []) as Array<{ name?: string }>).filter((c) => normalizeForMatch(c.name ?? "") !== normalizeForMatch(text));
        else {
          const cols = Object.keys(patch).filter((k) => fieldOfColumn(k) === l.field);
          if (cols.length) for (const k of cols) delete patch[k]; else cannotHold.push(`${l.field}: ${text.slice(0, 60)}`);
        }
      }
      for (const [i, after] of g.after) {
        const l = reportLines[i];
        if (l.field !== "round" || l.before !== null) continue;
        const k = insertLines.findIndex((x) => x.i === i);
        const r = k >= 0 ? plan.inserts[k] : undefined;
        if (!r) continue;
        const parsed = parseRoundLine(after);
        if (parsed.type && parsed.type !== r.round_type) r.round_type = parsed.type as typeof r.round_type;
        if (!parsed.lead && r.lead_investor) r.lead_investor = null as never;
      }
      // A round whose type another source of the same event states is cited with that source: its page and its headline (owner, regression gate: Paradox — never "Series C" with a quote that does not say it).
      for (const [i, c] of g.cited) {
        const l = reportLines[i];
        if (l.field !== "round" || l.before !== null) continue;
        const k = insertLines.findIndex((x) => x.i === i);
        const r = k >= 0 ? plan.inserts[k] : undefined;
        if (r && c.source_url) { (r as { source_url?: string | null }).source_url = c.source_url; typeCites.set(r, c); }
      }
      if (dropInserts.size) plan.inserts = plan.inserts.filter((_, k) => !dropInserts.has(k));
      for (let i = fieldWrites.length - 1; i >= 0; i--) if (!(fieldWrites[i].field.replace(/^(profile|metrics|market)\./, "") in patch)) fieldWrites.splice(i, 1);
      const out: PilotChange[] = [];
      reportLines.forEach((l, i) => { if (g.drop.has(i)) return; const c = g.cited.get(i); out.push(g.after.has(i) || c ? { ...l, ...(g.after.has(i) ? { after: g.after.get(i)! } : {}), ...(c ? { quote: c.quote, source_url: c.source_url } : {}) } : l); });
      reportLines.length = 0; reportLines.push(...out);
      for (const why of g.reasons) console.log(`    🚦    ${why}`);
      if (g.drop.size || g.after.size) console.log(`    🚦  The rules of the report applied before the write: ${g.drop.size} value(s) not written, ${g.after.size} changed${cannotHold.length ? ` · could not be held back: ${cannotHold.join(" | ")}` : ""}`);
    }
    // Which rule made each value (ruleRegistry.ts): the hits the collection kept, and three that show in the source itself.
    for (const l of reportLines) {
      const src = allSources.find((x) => x.url === l.source_url);
      l.rule = ruleOf(l, collected.ruleHits)
        || (src?.source_type === "registry" ? "register_record" : "")
        || (src?.query_label && /_local$/.test(src.query_label) ? "local_language_search" : "")
        || ((l.field === "competitor_declared") && /\bvs\.?\b/i.test(l.quote ?? "") ? "competitor_from_own_comparison_page" : "");
    }
    for (const c of reportLines) console.log(`    ${DRY_RUN ? "[DRY] would write" : "✏️  writing"} ${c.field}: ${c.before == null ? "" : `${JSON.stringify(c.before)} → `}${typeof c.after === "string" ? c.after : JSON.stringify(c.after)}  (${c.source_url ?? "no source"})`);
    if (!reportLines.length) console.log("    🟠 nothing to write for the open fields");
  }

  const fieldsPatched = Object.keys(patch).length;
  // EXISTING_CHANGES_FILE=<csv> (owner, 2026-12-02): every value already on file that this write would replace, fill inside a list entry or remove, one line each — a preview of the write, never part of it.
  if (process.env.EXISTING_CHANGES_FILE) {
    try {
      const changes = existingChanges(row as unknown as Record<string, unknown>, patch);
      const q = (v: unknown) => { const t = v == null ? "" : typeof v === "string" ? v : JSON.stringify(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
      if (changes.length) appendFileSync(process.env.EXISTING_CHANGES_FILE, changes.map((c) => [row.id, row.name, c.column, c.kind, c.entry ?? "", c.subfield ?? "", c.old, c.next].map(q).join(",")).join("\r\n") + "\r\n");
    } catch (e) { console.warn(`    ⚠️  existing changes not listed: ${String(e)}`); }
  }

  if (VERBOSE) {
    console.log(`    [VERBOSE] Full patch values${DRY_RUN ? " (would write)" : " (writing now)"}:`);
    console.log(JSON.stringify(patch, null, 2).split("\n").map((l) => `      ${l}`).join("\n"));
    if (fieldWrites.length > 0) {
      console.log("    [VERBOSE] Evidence:");
      for (const fw of fieldWrites) console.log(`      ${fw.field}: "${fw.value}" <- [${fw.source_id}] ${sourceById.get(fw.source_id)?.url ?? ""} "${fw.evidence_quote}"`);
    }
    if (plan.inserts.length > 0) {
      console.log(`    [VERBOSE] New rounds${DRY_RUN ? " (would insert)" : " (inserting now)"}:`);
      console.log(JSON.stringify(plan.inserts, null, 2).split("\n").map((l) => `      ${l}`).join("\n"));
    }
    if (plan.updates.length > 0) {
      console.log(`    [VERBOSE] Existing rounds filled${DRY_RUN ? " (would update)" : " (updating now)"}:`);
      for (const u of plan.updates) console.log(`      ${u.round_type} (${u.id}): ${JSON.stringify(u.patch)}`);
    }
    if (headcountPoints.length > 0) console.log(`    [VERBOSE] Headcount points: ${headcountPoints.map((p) => `${p.count}@${p.date}`).join(", ")}`);
    if (tagNames.length > 0) console.log(`    [VERBOSE] Sub-sector tags: ${tagNames.join(", ")}`);
  }

  if (DRY_RUN) {
    if (collected.roundHints?.length) console.log(`    [DRY] Would keep ${collected.roundHints.length} hint(s) in data_hints (not written as data)`);
    console.log(`    [DRY] Would patch: ${Object.keys(patch).join(", ") || "(nothing)"}`);
    console.log(`    [DRY] Would insert ${plan.inserts.length} new round(s): ${plan.inserts.map((r) => r.round_type).join(", ") || "none"} | fill ${plan.updates.length} existing round(s)`);
    if (headcountPoints.length > 0) console.log(`    [DRY] Would upsert headcount_history: ${headcountPoints.map((p) => `${p.count}@${p.date}`).join(", ")}`);
    if (tagSectorIds.length > 0) console.log(`    [DRY] Would tag sub-sectors: ${tagNames.join(", ")}`);
  } else {
    if (fieldsPatched > 0) {
      let { error } = await supabase.from("startups").update(patch).eq("id", row.id);
      // Another startup already holds this website (unique index): retry
      // without it rather than lose the rest of the patch.
      if (error && (error as { code?: string }).code === "23505" && patch.website) {
        console.warn(`    ⚠️  Website "${patch.website}" already belongs to another startup — retrying without it.`);
        delete patch.website;
        ({ error } = await supabase.from("startups").update(patch).eq("id", row.id));
      }
      if (error) console.warn(`    ⚠️  Profile patch failed: ${error.message}`);
      else await recordChanges(startupChanges(row.id, row as unknown as Record<string, unknown>, patch, runId));
      if (!error && typeof patch.website === "string") {
        const d = websiteDomain(patch.website);
        if (d) startupByDomain.set(d, { id: row.id, name: row.name });
      }
    }

    if (tagSectorIds.length > 0) {
      const { error: tagErr } = await supabase.from("startup_sub_sectors").upsert(
        tagSectorIds.map((sector_id) => ({ startup_id: row.id, sector_id })),
        { onConflict: "startup_id,sector_id", ignoreDuplicates: true },
      );
      if (tagErr) console.warn(`    ⚠️  Sub-sector tag write failed: ${tagErr.message}`);
    }

    // field_provenance keeps the page's own words (quote_original) and, when the page was translated, the English it was verified against (quote_translated) — owner, round 10.
    const insertProvenance = async (record: Record<string, unknown>, quote: string | null, source: (typeof allSources)[number] | undefined): Promise<string | null> => {
      const pair = quote ? quotePair(quote, source) : { original: "", translated: null };
      const full = { ...record, evidence_quote: quote ? markTranslatedQuote(quote, source) : quote, quote_original: pair.original || null, quote_translated: pair.translated };
      let { error } = await supabase.from("field_provenance").insert(full);
      // Before migration 20261201000000 the two columns do not exist: the row is written without them rather than not at all.
      if (error && /quote_(original|translated)/.test(error.message)) {
        const { quote_original: _o, quote_translated: _t, ...old } = full;
        ({ error } = await supabase.from("field_provenance").insert(old));
        if (!error) console.warn("    ⚠️  field_provenance written without quote_original / quote_translated — run migration 20261201000000.");
      }
      return error ? error.message : null;
    };
    const writeProvenance = async (fw: { field: string; value: unknown; source_id: string; evidence_quote: string; source_type: SourceType }) => {
      const provenanceErr = await insertProvenance({
        startup_id: row.id, field: fw.field, value: fw.value, source_url: sourceById.get(fw.source_id)?.url,
        source_type: fw.source_type, confidence: computeFieldConfidence([{ source_type: fw.source_type }]), run_id: runId,
      }, fw.evidence_quote, sourceById.get(fw.source_id));
      if (provenanceErr) console.warn(`    ⚠️  field_provenance insert failed (${fw.field}): ${provenanceErr}`);
    };
    for (const fw of fieldWrites) await writeProvenance(fw);
    // News, founders, leaders and patents live in jsonb lists with no source of their own: each value written gets a
    // field_provenance row (owner, 2026-11-08), so that every value of a batch has its source on file.
    const listKey: Record<string, (after: unknown) => string> = {
      news: (a) => `news.${String(a).split(" — ").slice(1).join(" — ").slice(0, 120)}`,
      founder: (a) => `founders.${String(a).split(" — ")[0]}`,
      founder_linkedin: (a) => `founders.${String(a).split(" — ")[0]}.linkedin_url`,
      leader_linkedin: (a) => `leadership.${String(a).split(" — ")[0]}.linkedin_url`,
      leader: (a) => `leadership.${String(a).split(" — ")[0]}`,
      board: (a) => `leadership.${String(a).split(" — ")[0]}`,
      patent: (a) => `patents.${String(a).split(" ")[0]}`,
    };
    for (const rl of reportLines.filter((r) => listKey[r.field] && r.source_url)) {
      const src = allSources.find((x) => x.url === rl.source_url);
      const lpErr = await insertProvenance({
        startup_id: row.id, field: listKey[rl.field](rl.after), value: rl.after, source_url: rl.source_url,
        source_type: src?.source_type ?? (rl.field === "patent" ? "registry" : "news"),
        confidence: computeFieldConfidence([{ source_type: src?.source_type ?? "news" }]), run_id: runId,
      }, rl.quote ?? (typeof rl.after === "string" ? rl.after.slice(0, 200) : null), src);
      if (lpErr) console.warn(`    ⚠️  field_provenance insert failed (${rl.field}): ${lpErr}`);
    }
    // A round's amount / valuation / date / lead: field "funding_rounds.<id>.<column>".
    const roundProvenance = async (roundId: string, written: Parameters<typeof roundFieldEvidence>[0]) => {
      const cite = typeCites.get(written);
      for (const e of roundFieldEvidence(written, funding.funding_rounds)) {
        if (cite && e.field === "round_type") continue;   // the type rests on the source that states it (below), not on the amount's
        await writeProvenance({ field: `funding_rounds.${roundId}.${e.field}`, value: e.value, source_id: e.source_id, evidence_quote: e.evidence_quote, source_type: sourceTypeFor(e.source_id) ?? "model_inferred" });
      }
      if (cite) {
        let src = allSources.find((x) => x.url === cite.source_url);
        if (!src) { src = { source_id: `T${allSources.length + 1}`, source_type: "news", url: cite.source_url, title: cite.quote, content: cite.quote, provider: "serper", query_label: "round_type_cited" } as LabeledSource; allSources.push(src); sourceById.set(src.source_id, src); }
        await writeProvenance({ field: `funding_rounds.${roundId}.round_type`, value: (written as { round_type?: string }).round_type ?? "", source_id: src.source_id, evidence_quote: cite.quote, source_type: sourceTypeFor(src.source_id) ?? "news" });
      }
    };

    for (const h of badHeadcountOnFile) {
      const { error: delErr } = await supabase.from("headcount_history").delete().eq("id", h.id);
      if (delErr) console.warn(`    ⚠️  headcount_history delete failed (${h.snapshot_date}): ${delErr.message}`);
    }

    // recorded_date is what the Talent & Growth chart and the score read,
    // so a backfilled point carries its own date there too, not "now".
    for (const p of headcountPoints) {
      const base = { startup_id: row.id, employee_count: p.count, snapshot_date: p.date, recorded_date: `${p.date}T00:00:00Z` };
      let { error: hcErr } = await supabase.from("headcount_history").upsert({
        ...base, point_type: p.pointType ?? "observed", source_url: p.sourceUrl ?? null, evidence_quote: p.quote ?? null,
        measure: p.measure ?? null, is_lower_bound: !!p.lowerBound, employee_count_max: p.countMax ?? null, ...(runId ? { run_id: runId } : {}),
      }, { onConflict: "startup_id,snapshot_date,point_type" });
      // Before migration 20261203000200 there is no run_id column: the point is written without it (and cannot be undone by run).
      if (hcErr && /run_id/.test(hcErr.message)) ({ error: hcErr } = await supabase.from("headcount_history").upsert({
        ...base, point_type: p.pointType ?? "observed", source_url: p.sourceUrl ?? null, evidence_quote: p.quote ?? null,
        measure: p.measure ?? null, is_lower_bound: !!p.lowerBound, employee_count_max: p.countMax ?? null,
      }, { onConflict: "startup_id,snapshot_date,point_type" }));
      // Before migration 20261117000000 the columns are missing: the point is still written (the older day key).
      if (hcErr && /point_type|source_url|evidence_quote|measure|is_lower_bound|employee_count_max|constraint/.test(hcErr.message)) ({ error: hcErr } = await supabase.from("headcount_history").upsert(base, { onConflict: "startup_id,snapshot_date" }));
      if (hcErr) console.warn(`    ⚠️  headcount_history upsert failed (${p.date}): ${hcErr.message}`);
    }

    for (const round of plan.inserts) {
      const roundRow = {
        startup_id: row.id, round_type: round.round_type === "Unknown" ? null : round.round_type,
        amount_raised: round.amount_raised ?? null, valuation: round.valuation ?? null,
        amount_original: round.amount_currency ? (round.amount_original ?? null) : null, amount_currency: round.amount_currency ?? null,
        is_valuation_estimated: round.valuation != null ? (round.is_valuation_estimated ?? null) : null,
        announcement_date: roundDateForColumn(round.announcement_date).date, source_url: round.source_url ?? null,
        announcement_date_precision: round.announcement_date ? (round.announcement_date_precision ?? roundDateForColumn(round.announcement_date).precision) : null,
        lead_investor: round.lead_investor ?? null,
        investors: round.other_investors && round.other_investors.length > 0 ? round.other_investors : null,
        investor_amounts: round.investor_amounts && round.investor_amounts.length > 0 ? round.investor_amounts : null,
      };
      const { data: inserted, error: roundErr } = await supabase.from("funding_rounds").insert(roundRow).select("id").single();
      if (roundErr) console.warn(`    ⚠️  Round insert failed (${round.round_type}): ${roundErr.message}`);
      else {
        summary.totalRoundsInserted++;
        if (inserted?.id) {
          await roundProvenance(inserted.id as string, round);
          await recordChanges([roundInsertChange(row.id, inserted.id as string, roundRow, runId)]);
        }
      }
    }
    for (const u of plan.updates) {
      const { error: updErr } = await supabase.from("funding_rounds").update(u.patch).eq("id", u.id);
      if (updErr) console.warn(`    ⚠️  Round update failed (${u.round_type}): ${updErr.message}`);
      else {
        summary.totalRoundsUpdated++;
        await roundProvenance(u.id, u.patch);
        const before = (existingRefs.find((r) => r.id === u.id) ?? {}) as Record<string, unknown>;
        await recordChanges(roundUpdateChanges(row.id, u.id, before, u.patch, runId));
      }
    }

    // Hints (hints.ts): rounds only a data platform states — kept for the next
    // run to search again, never written as data; confirmed ones are closed.
    if (!PILOT) await saveHints(supabase, row.id, collected, runId);

    // Domains on no list that a round came from: the owner's weekly review list (roundSources.ts).
    for (const d of PILOT ? [] : new Map((collected.unlistedDomains ?? []).map((x) => [x.domain, x])).values()) {
      const { error: domErr } = await supabase.rpc("note_source_domain", { p_domain: d.domain, p_url: d.url, p_startup_id: row.id });
      if (domErr) console.warn(`    ⚠️  source_domain_review (${d.domain}): ${domErr.message}`);
    }

    if (!PILOT) await supabase.from("startups").update({ last_enriched_at: new Date().toISOString() }).eq("id", row.id);
    // Every page this run sent to Claude: a later update skips them.
    if (!PILOT) { seen?.add(allSources.map((src) => src.url)); seen?.save(); }
    // Marks the company as written by v2; the Private Market page always
    // lists such companies (migration 20261010000000). A separate update,
    // so a database without that column yet still gets last_enriched_at.
    // Only when this run wrote the description (owner, 2026-11-09): the Private Market lists every company with this stamp, whatever
    // else it holds, and a company that got a news item or a patent is not a card worth listing. Until the description field is open
    // and written, v2 puts no company on that page (a company the view's own bar admits — description and completeness ≥ 7 — still is).
    // A pilot run lists its companies the same way (owner, round 10: ten enriched companies were written by the pilot and did not appear on the platform, because the stamp was a
    // full-run privilege): the stamp is set when THIS run wrote the description, in a pilot or not.
    if (typeof patch.description === "string" && patch.description.trim().length > 0) {
      const { error: markErr } = await supabase.from("startups").update({ enriched_v2_at: new Date().toISOString() }).eq("id", row.id);
      if (markErr && !warnedNoEnrichedV2Column) {
        warnedNoEnrichedV2Column = true;
        console.warn(`    ⚠️  enriched_v2_at not set (${markErr.message}) — apply migration 20261010000000.`);
      }
    }

    const { data: scoreData } = PILOT ? { data: null } : await supabase.rpc("calculate_alphamap_score", { p_startup_id: row.id });
    const score = scoreData as { score?: number; tier?: string } | null;
    if (score?.score != null) {
      await supabase.from("alphamap_score_history").upsert(
        { startup_id: row.id, score: Math.round(score.score), tier: score.tier ?? null, snapshot_date: new Date().toISOString().slice(0, 10) },
        { onConflict: "startup_id,snapshot_date" },
      );
    }
  }

  summary.totalFieldsPatched += fieldsPatched;
  summary.totalNewsAdded += newsAdded;
  summary.totalCompetitorsAdded += Math.max(0, competitorsAdded);
  const anyWrite = fieldsPatched > 0 || plan.inserts.length > 0 || plan.updates.length > 0 || headcountPoints.length > 0;
  summary.tally[anyWrite ? "success" : "partial"]++;

  const totalRaised = computeTotalRaised([...existingRefs, ...plan.inserts]);
  const totalDebt = computeDebtRaised([...existingRefs, ...plan.inserts]);
  const parts = [
    `${fieldsPatched} field(s)`,
    `rounds +${plan.inserts.length} new / ${plan.updates.length} filled${plan.conflicts.length ? ` / ${plan.conflicts.length} conflict(s)` : ""}`,
    totalRaised > 0 ? `total raised $${(totalRaised / 1e6).toFixed(1)}M` : null,
    totalDebt > 0 ? `debt $${(totalDebt / 1e6).toFixed(1)}M` : null,
    `${competitorsAdded > 0 ? `+${competitorsAdded}` : 0} competitor(s)`,
    `${newsAdded > 0 ? `+${newsAdded}` : 0} news`,
    headcountPoints.length ? `${headcountPoints.length} headcount point(s)` : null,
    tagNames.length ? `tags: ${tagNames.join(", ")}` : null,
  ].filter(Boolean);
  console.log(`    ${anyWrite ? "✅" : "🟠"} ${parts.join(" | ")}`);
  return {
    anyWrite, patch, roundInserts: plan.inserts, roundUpdates: plan.updates,
    headcountPoints, tags: OPEN ? [] : tagNames, newsAdded, competitorsAdded: Math.max(0, competitorsAdded),
    ...(OPEN ? { pilot: reportLines } : {}),
  };
}
