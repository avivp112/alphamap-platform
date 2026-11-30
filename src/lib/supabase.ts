import { createClient } from "@supabase/supabase-js";
import type { HfSummary } from "./hfSummary";
import type { CompanyCandidate, CandidateSource, CandidateStatus, CandidatePreview } from "./candidateReview";
import { TAB_STATUSES, type CheckPromotion, type PromotionTab } from "./checkPromotion";
import { sanitizeSearch, type DealFeedRow, type DealFeedStats, type DealKind, type DealSort } from "./dealFeed";
import {
  CheckRequestError,
  type CheckFormValues, type CompanyCheckRow, type ConfirmResponse, type IdentifyResponse, type DeepenStatus,
} from "./companyCheck";
import { documentPath, type CrmCompany, type CrmDocument, type DealTerm } from "./crm";

import { countryFilterOr } from "./countryFilter";
import { valuationOrClause, EMPTY_RANGE, type StartupSort } from "./startupFilters";
import { filedCutoff, NO_MATCH_ID } from "./dealFilters";
import type { FundFiling } from "./vcFirms";
const rawUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const rawKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * Which of the two required build-time variables are missing, if any.
 *
 * Vite inlines import.meta.env.VITE_* at BUILD time, so a deploy built without
 * these is permanently broken no matter what the runtime environment holds —
 * and createClient(undefined, undefined) throws "supabaseUrl is required"
 * while this module is still being imported. That throw happens before React
 * ever mounts, so nothing catches it and the user gets a silent white screen
 * with the real cause buried in the console.
 *
 * So: report the problem instead of throwing. main.tsx checks this and renders
 * a readable message naming the missing variables.
 */
export const missingSupabaseEnv: string[] = [
  ...(rawUrl?.trim() ? [] : ["VITE_SUPABASE_URL"]),
  ...(rawKey?.trim() ? [] : ["VITE_SUPABASE_ANON_KEY"]),
];

// Syntactically valid placeholders so createClient cannot throw at import
// time. They are never reached: main.tsx refuses to mount the app when
// missingSupabaseEnv is non-empty.
const supabaseUrl = rawUrl?.trim() || "https://missing-config.invalid";
const supabaseAnonKey = rawKey?.trim() || "missing-config";

// "Remember me" by default — the session (and its refresh token) is persisted
// to localStorage and silently refreshed in the background, so a signed-in
// visitor stays signed in across visits/restarts until they explicitly log
// out (TopNav's handleSignOut is the only place that calls auth.signOut()).
// These are already supabase-js's defaults; spelled out explicitly here so
// the "stay logged in" behavior is a documented decision, not an accident of
// defaults someone could silently change later.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: typeof window !== "undefined" ? window.localStorage : undefined,
  },
});

export type RoundType =
  | "Pre-Seed" | "Seed"
  | "Series A" | "Series B" | "Series C" | "Series D" | "Series E+"
  | "Growth" | "Bridge" | "Convertible Note"
  | "Bootstrapped" | "Grant" | "Acquired"
  // Non-VC financial events — categorized distinctly so the scoring engine
  // can exclude them from equity-capital math (a debt facility is not a
  // dilutive round; a secondary sends no money to the company; a PE buyout
  // signals the mature_private archetype rather than venture traction).
  | "PE Buyout" | "Secondary" | "Debt"
  | "Other";

export type GrowthTrend =
  | "rapid growth" | "moderate growth" | "stable" | "reduction" | "unknown";

// Background signals feeding the AlphaMap Score's Founder & Team Quality
// pillar (see calculate_alphamap_score / scripts/bulk_enrich_all.ts) — any
// ONE person on the team carrying a flag counts for the whole company.
// Absent/undefined reads as false, never a penalty by itself; these are
// only ever set when genuinely verified, never guessed.
export interface PersonQualityTags {
  had_prior_exit?: boolean | null;    // founded a company that was acquired or IPO'd
  elite_background?: boolean | null;  // elite technical/military unit, top R&D lab
  notable_pedigree?: boolean | null;  // key role at a unicorn, or an elite university degree
}

export interface Leader extends PersonQualityTags {
  name: string;
  role: string;
  /** "board": a board member, shown apart from the management. */
  group?: "board" | null;
  linkedin_url?: string | null;
  // When this person joined, if known — feeds the Recency & Activity pillar
  // ("a C-level hire in the last 30-90 days"). Best-effort; omitted far
  // more often than it's known.
  joined_date?: string | null;
  // 1-2 sentence professional background. Best-effort; omitted far more
  // often than it's known.
  bio?: string | null;
}

export interface Founder extends PersonQualityTags {
  name: string;
  linkedin_url?: string | null;
  // Current title, e.g. "CEO & Co-Founder". Best-effort; omitted when not
  // stated anywhere in the research.
  title?: string | null;
  // 1-2 sentence professional background. Best-effort; omitted far more
  // often than it's known.
  bio?: string | null;
}

// Individual patent/patent-application record — richer than the older
// patent_count/patent_fields summary scalars (which stay as-is; patents[]
// is additive, not a replacement). See supabase/migrations/
// 20260907000000_startups_patents_column.sql.
export interface PatentRecord {
  title: string;
  patent_number?: string | null;
  filing_date?: string | null;
  url?: string | null;
  summary?: string | null;
}

export type ConfidenceLevel = "low" | "medium" | "high";

// A reported ARR milestone — a dated history, not a one-shot fact (a company
// can report several over time). Auto-populated by scripts/bulk_enrich_all.ts,
// append-and-dedupe (never overwritten wholesale).
export interface ArrMilestone {
  arr: number;
  date: string;
  source?: string | null;
  confidence?: ConfidenceLevel | null;
}

// A single CURRENT best-estimate revenue range (not a history — see
// ArrMilestone for that). Fill-null-only.
export interface RevenueEstimate {
  range_low?: number | null;
  range_high?: number | null;
  as_of_date?: string | null;
  source?: string | null;
  confidence?: ConfidenceLevel | null;
}

// A press/analyst-reported valuation NOT tied to a specific funding_rounds
// entry — distinct from FundingRound.valuation, which belongs to one
// specific announced round. Append-and-dedupe, same as ArrMilestone.
export interface ValuationBenchmark {
  valuation: number;
  date?: string | null;
  source?: string | null;
  is_estimated?: boolean | null;
}

// startup_id is set when the competitor could be matched to another row in
// this table by website domain (see scripts/bulk_enrich_all.ts), enabling a
// clickable cross-reference; null when the competitor isn't one we track.
export interface Competitor {
  name: string;
  website?: string | null;
  how_it_competes: string;
  startup_id?: string | null;
  /** The primary source that says they compete (enrichment v2, 2026-10-26 on). */
  source_url?: string | null;
  /** Written before sources were required and not checked since: shown with an "Unverified" label (src/lib/competitors.ts). */
  unverified?: boolean;
  /** A verification run could not confirm it: not shown. */
  hidden?: boolean;
  /** declared: a source says they compete (or no tier, written before the tiers). market: an allowed source puts both in one market (owner, 2026-11-07). */
  tier?: "declared" | "market";
}

// One entry per investor whose SPECIFIC dollar contribution to a round is
// disclosed — rare; most rounds only report the round total (amount_raised).
export interface InvestorAmount { name: string; amount: number }

export interface FundingRound {
  id: string;
  startup_id: string;
  round_type: RoundType | null;
  amount_raised: number | null;
  /** The figure and currency the source states, when not USD; amount_raised is then a USD estimate. */
  amount_original?: number | null;
  amount_currency?: string | null;
  valuation: number | null;
  is_valuation_estimated: boolean | null;
  announcement_date: string | null;
  /** How much of announcement_date a source states; "year" = only the year (stored YYYY-01-01). */
  announcement_date_precision?: "day" | "month" | "year" | null;
  source_url: string | null;
  lead_investor: string | null;
  investors: string[] | null;
  investor_amounts?: InvestorAmount[] | null;
  created_at: string;
}

// acquired_startup_id is set when the acquired company could be matched to
// another row in this table by website domain, same as Competitor.
export interface Acquisition {
  company_name: string;
  website?: string | null;
  acquired_date?: string | null;
  amount?: number | null;
  description?: string | null;
  acquired_startup_id?: string | null;
}

// Company social profiles — distinct from a person's own linkedin_url
// inside founders/leadership. Fill-null only, same as website.
export interface CompanySocialLinks {
  linkedin_url?: string | null;
  facebook_url?: string | null;
  instagram_url?: string | null;
}

// Auto-populated by scripts/bulk_enrich_all.ts — same fill-null-when-empty
// write policy as competitors/acquisitions.
export interface NewsItem {
  title: string;
  url: string;
  source?: string | null;
  published_date?: string | null;
  // Best-effort — omitted by the enrichment pipeline when the article's own
  // page doesn't expose them (e.g. no og:image, or a paywalled summary).
  summary?: string | null;
  image_url?: string | null;
}

// News articles enriched before image_url existed (most of them, at least
// until the next bulk_enrich_all.ts pass touches each company again) don't
// carry one. Rather than wait on a full re-enrichment, fetch it on demand
// client-side via the fetch-article-image Edge Function, which fetches the
// article's own page server-side (the browser can't — CORS) and reads its
// og:image/twitter:image share-preview tag. In-memory cache (not persisted
// to the DB — the anon client has no write access to startups.news) so the
// same article shown twice in one session only triggers one fetch.
const articleImageCache = new Map<string, Promise<string | null>>();

export async function fetchArticleImage(url: string): Promise<string | null> {
  const cached = articleImageCache.get(url);
  if (cached) return cached;
  const promise = supabase.functions
    .invoke("fetch-article-image", { method: "POST", body: { url } })
    .then(({ data, error }) => (error ? null : (data?.image_url ?? null)))
    .catch(() => null);
  articleImageCache.set(url, promise);
  return promise;
}

export interface Startup extends CompanySocialLinks {
  id: string;
  name: string;
  /** active | acquired | majority_acquired | ipo | closed. Exit details: acquired_by, exit_date; brand_after_acquisition is the name it trades under after a purchase. */
  status?: string | null;
  acquired_by?: string | null;
  exit_date?: string | null;
  brand_after_acquisition?: string | null;
  website: string | null;
  description: string | null;
  industry: string | null;
  founded_year: number | null;
  employee_count: number | null;
  growth_trend: GrowthTrend | null;
  leadership: Leader[] | null;
  country: string | null;
  city: string | null;
  /** Where it was founded, beside the HQ in country (migration 20261104000000; src/lib/origin.ts). */
  founding_country?: string | null;
  /** Offices the company's own site lists; shown when no HQ is declared (migration 20261115000000). */
  offices?: Array<{ city: string; country?: string | null; source_url?: string | null }> | null;
  israel_rnd_center?: boolean | null;
  founders: Founder[] | null;
  created_at: string;
  updated_at: string;
  news?: NewsItem[] | null;
  // Resolved via PostgREST FK embedding in fetchStartupDetail — the single
  // stored sector_id name (this company's main/primary field), when set.
  // Falls back to the client-side keyword classifier (classifyIndustry)
  // when null, same COALESCE precedence the startups_search view already
  // uses server-side.
  sector?: { name: string } | null;
  // Every OTHER field this company meaningfully operates in (typically
  // 1-4), from the startup_sub_sectors join table — see
  // supabase/migrations/20260915000000_startup_sub_sector_tags.sql. Free to
  // include sectors from a different parent tree than `sector` above (e.g.
  // a biotech company also tagged "AI Agents").
  sub_sectors?: { sector: { name: string } | null }[] | null;
  funding_rounds: FundingRound[];
  // Auto-populated by scripts/bulk_enrich_all.ts (fill-null only — never
  // overwrites pre-existing curated data). Accepts the legacy plain-string
  // shape too, for any rows written before the structured format landed.
  competitors?: (Competitor | string)[] | null;
  // Companies THIS startup has acquired (outbound only — being acquired is
  // tracked via a funding_rounds row with round_type 'Acquired'). Same
  // fill-null write policy as competitors.
  acquisitions?: Acquisition[] | null;
  // Best-effort IP signal — NULL means "not found", never "zero patents".
  patent_count?: number | null;
  patent_fields?: string[] | null;
  // Individual patent/application records — distinct from, and additive
  // alongside, the patent_count/patent_fields summary above. Fill-null-when-
  // empty, same policy as competitors/acquisitions/news.
  patents?: PatentRecord[] | null;
  // Claude's assessment (as of the last enrichment run) of whether
  // funding_rounds is this company's complete history. NULL = not yet
  // assessed. FALSE = a gap is suspected (e.g. a Series B+ round found with
  // no earlier Seed/Series A) — surface a warning rather than presenting
  // the rounds shown as if they were the whole story.
  funding_history_complete?: boolean | null;
  // 1-2 sentence differentiator/positioning statement, distinct from the
  // fuller multi-sentence `description`. Fill-null-only.
  value_proposition?: string | null;
  // Best-fit employee-count bracket (e.g. "51-200"), alongside the exact
  // employee_count above — some sources only ever report a range.
  // Always refreshed (time-varying), same as employee_count/growth_trend.
  employee_range?: string | null;
  // Core technologies/frameworks the company is known to build on.
  // Best-effort, fill-null-when-empty.
  tech_stack?: string[] | null;
  // Company/org GitHub and Hugging Face pages. Fill-null-only.
  github_url?: string | null;
  huggingface_url?: string | null;
  // ARR/revenue/valuation signals found independent of (or alongside) an
  // announced funding round. See each type's own doc comment above.
  arr_milestones?: ArrMilestone[] | null;
  revenue_estimate?: RevenueEstimate | null;
  valuation_benchmarks?: ValuationBenchmark[] | null;
}

// PostgREST caps any single response at its configured max-rows (1000 by
// default), so a plain unpaginated select silently truncates once the table
// grows past that — this loops in batches until a short page signals the end,
// so callers that genuinely need the whole table (e.g. GlobalTechHubMap) get
// all of it regardless of how large `startups` gets.
export async function fetchStartups(): Promise<Startup[]> {
  const BATCH = 1000;
  const all: Startup[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from("startups")
      .select("*, funding_rounds(*)")
      .order("created_at", { ascending: false })
      .range(from, from + BATCH - 1);
    if (error) throw error;
    const batch = (data ?? []) as Startup[];
    all.push(...batch);
    if (batch.length < BATCH) break;
    from += BATCH;
  }
  return all;
}

// ── Startups Hub: server-side filtered + paginated search ───────────────────
// Backed by the `startups_search` view (see supabase/migrations/
// 20260713000000_startups_scalable_search.sql), which precomputes the latest
// funding round, total raised, sector bucket, and a scalable peer_count — so
// none of this needs the full `startups` table (or its funding_rounds) in
// memory. Every field below lives directly on that view.
export interface StartupListRow {
  id: string;
  name: string;
  /** active | acquired | majority_acquired | ipo | closed (startups.status, carried by the search view). */
  status?: string | null;
  acquired_by?: string | null;
  exit_date?: string | null;
  website: string | null;
  description: string | null;
  industry: string | null;
  founded_year: number | null;
  employee_count: number | null;
  growth_trend: GrowthTrend | null;
  leadership: Leader[] | null;
  country: string | null;
  city: string | null;
  founders: Founder[] | null;
  created_at: string;
  updated_at: string;
  competitors?: (Competitor | string)[] | null;
  sector_parent: string;
  // Every OTHER field this company is tagged with, beyond sector_parent —
  // see startup_sub_sectors / supabase/migrations/20260915000000.
  sub_sector_names: string[];
  stage_group_val: "early" | "growth" | "late" | "unknown";
  latest_round_type: RoundType | null;
  latest_valuation: number | null;
  latest_round_date: string | null;
  latest_round_is_estimated: boolean | null;
  total_raised: number;
  has_recent_round: boolean;
  peer_count: number;
  peer_count_valid: boolean;
  // 0-15, one point per populated field (website, description, industry,
  // funding data, etc.) — powers the Private Market page's default sort,
  // best-documented companies first.
  completeness_score: number;
  // From startups_market only (migration 20261105000000) — absent on the
  // startups_search fallback.
  founding_country?: string | null;
  israel_rnd_center?: boolean | null;
  israel_related?: boolean;
}

export interface StartupSearchFilters {
  search?: string;
  sectorParent?: string;
  // Dynamic ILIKE-OR patterns for sub-sector drill-down, built client-side
  // from the same INDUSTRY_KEYWORD_MAP used for display classification —
  // avoids duplicating ~90 keyword→sub mappings as SQL. Used by the
  // sidebar's hierarchical (parent-then-child) filter.
  sectorSubKeywords?: string[];
  // Exact match against a single stored sub-sector TAG (startup_sub_sectors
  // / sub_sector_names) — used when a user clicks a sub-sector chip on a
  // company's tearsheet to see every other company sharing that tag,
  // independent of what either company's own main sector is.
  subSectorTag?: string;
  country?: string;
  /** HQ, founding country or R&D centre in Israel (startups_market.israel_related). */
  israelRelated?: boolean;
  city?: string;
  stageRoundTypes?: RoundType[];
  headcountMin?: number;
  headcountMax?: number;
  momentum?: boolean;
  density?: "crowded" | "blue-ocean";
  /** Latest funding round announced within this many days of today. */
  fundedWithinDays?: number;
  /** Startups the signed-in user has explicitly passed on — permanently
   * excluded, not just hidden for the session (see fetchPassedStartupIds). */
  excludeStartupIds?: string[];
  /** Whole USD. Applies to startups_market.latest_valuation. */
  valuationMin?: number;
  valuationMax?: number;
  /** With a valuation bound: also keep companies that have no valuation on record. */
  valuationIncludeUnknown?: boolean;
  /** Whole USD. Applies to startups_market.total_raised. */
  raisedMin?: number;
  raisedMax?: number;
  /** Profile row updated within this many days of today. */
  updatedWithinDays?: number;
}

export const STARTUPS_PAGE_SIZE = 40;

function applyStartupSearchFilters(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query: any,
  filters: StartupSearchFilters,
  relation: string = MARKET_VIEW,
) {
  let q = query;
  if (filters.search) {
    // Name only — country/city/sector already have their own dedicated
    // filters, and matching them here too (plus a loose description
    // substring match) let searches for one company surface a page full of
    // unrelated companies whose description happened to share a word.
    // Typing a real company name should reliably surface that company.
    const term = filters.search.replace(/[%,]/g, "");
    q = q.ilike("name", `%${term}%`);
  }
  if (filters.sectorParent) q = q.eq("sector_parent", filters.sectorParent);
  if (filters.sectorSubKeywords && filters.sectorSubKeywords.length > 0) {
    q = q.or(filters.sectorSubKeywords.map((k) => `industry.ilike.%${k.replace(/[%,]/g, "")}%`).join(","));
  }
  if (filters.subSectorTag) q = q.contains("sub_sector_names", [filters.subSectorTag]);
  if (filters.country) {
    // A country lists HQ, offices and founding country (src/lib/countryFilter.ts) —
    // on startups_market, which carries founding_country and office_countries.
    const byOrigin = relation === MARKET_VIEW ? countryFilterOr(filters.country) : null;
    q = byOrigin ? q.or(byOrigin) : q.eq("country", filters.country);
  }
  if (filters.israelRelated) q = q.eq("israel_related", true);
  if (filters.city) q = q.or(`city.ilike.%${filters.city}%,country.ilike.%${filters.city}%`);
  if (filters.stageRoundTypes && filters.stageRoundTypes.length > 0) {
    q = q.in("latest_round_type", filters.stageRoundTypes);
  }
  if (filters.headcountMin != null) q = q.gte("employee_count", filters.headcountMin);
  if (filters.headcountMax != null) q = q.lte("employee_count", filters.headcountMax);
  if (filters.momentum) {
    q = q.eq("has_recent_round", true).in("growth_trend", ["rapid growth", "moderate growth"]);
  }
  if (filters.density === "crowded")    q = q.eq("peer_count_valid", true).gte("peer_count", 4);
  if (filters.density === "blue-ocean") q = q.eq("peer_count_valid", true).lte("peer_count", 2);
  if (filters.fundedWithinDays != null) {
    const cutoff = new Date(Date.now() - filters.fundedWithinDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    q = q.gte("latest_round_date", cutoff);
  }
  if (filters.valuationMin != null || filters.valuationMax != null) {
    const range = { min: filters.valuationMin ?? null, max: filters.valuationMax ?? null, includeUnknown: filters.valuationIncludeUnknown ?? EMPTY_RANGE.includeUnknown };
    const orClause = valuationOrClause(range);
    if (orClause) {
      q = q.or(orClause);
    } else {
      if (filters.valuationMin != null) q = q.gte("latest_valuation", filters.valuationMin);
      if (filters.valuationMax != null) q = q.lte("latest_valuation", filters.valuationMax);
    }
  }
  if (filters.raisedMin != null) q = q.gte("total_raised", filters.raisedMin);
  if (filters.raisedMax != null) q = q.lte("total_raised", filters.raisedMax);
  if (filters.updatedWithinDays != null) {
    const cutoff = new Date(Date.now() - filters.updatedWithinDays * 24 * 60 * 60 * 1000).toISOString();
    q = q.gte("updated_at", cutoff);
  }
  if (filters.excludeStartupIds && filters.excludeStartupIds.length > 0) {
    q = q.not("id", "in", `(${filters.excludeStartupIds.join(",")})`);
  }
  return q;
}

// The Private Market page reads startups_market: startups_search limited to
// companies with real data on them — enriched by v1 or v2, not just a few
// imported basics (migration 20261010000000). Until that migration is applied the view doesn't exist,
// and the page falls back to the full startups_search instead of breaking.
let marketViewMissing = false;
const MARKET_VIEW = "startups_market";

export function isMissingRelation(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  // A missing COLUMN (42703: the Israel-related filter before migration
  // 20261105000000) is not a missing view — falling back would swap the
  // curated list for every company on file.
  if (error.code === "42703" || /column .* does not exist/i.test(error.message ?? "")) return false;
  return error.code === "PGRST205" || error.code === "42P01" || /does not exist|could not find the table/i.test(error.message ?? "");
}

async function fromMarket<T>(run: (relation: string) => PromiseLike<{ data: T; error: { code?: string; message?: string } | null; count?: number | null }>) {
  if (!marketViewMissing) {
    const res = await run(MARKET_VIEW);
    if (!isMissingRelation(res.error)) return res;
    marketViewMissing = true;
  }
  return run("startups_search");
}

export async function fetchStartupsPage(
  filters: StartupSearchFilters,
  page: number,
  sort?: StartupSort | null,
): Promise<StartupListRow[]> {
  const from = (page - 1) * STARTUPS_PAGE_SIZE;
  const to = from + STARTUPS_PAGE_SIZE - 1;
  const { data, error } = await fromMarket((relation) => {
    const base = applyStartupSearchFilters(supabase.from(relation).select("*"), filters, relation);
    // An explicit sort puts rows with no value last whichever way it points, and ends on
    // id so a row never repeats or vanishes between pages. Without one the order is
    // unchanged: best-documented companies first, then most recently updated.
    const ordered = sort
      ? base.order(sort.key, { ascending: sort.dir === "asc", nullsFirst: false }).order("id", { ascending: true })
      : base.order("completeness_score", { ascending: false }).order("updated_at", { ascending: false });
    return ordered.range(from, to);
  });
  if (error) throw error;
  return (data ?? []) as StartupListRow[];
}

// Export cap — large enough to cover any realistic filtered slice of the
// database, small enough that the browser isn't asked to hold/serialize an
// unbounded CSV. Fetched in PostgREST's max page size (1000) per request.
export const EXPORT_ROW_CAP = 5000;

export async function fetchStartupsForExport(filters: StartupSearchFilters): Promise<StartupListRow[]> {
  const batchSize = 1000;
  const out: StartupListRow[] = [];
  for (let from = 0; from < EXPORT_ROW_CAP; from += batchSize) {
    const to = Math.min(from + batchSize, EXPORT_ROW_CAP) - 1;
    const { data, error } = await fromMarket((relation) =>
      applyStartupSearchFilters(supabase.from(relation).select("*"), filters, relation)
        .order("completeness_score", { ascending: false })
        .order("updated_at", { ascending: false })
        .range(from, to),
    );
    if (error) throw error;
    const batch = (data ?? []) as StartupListRow[];
    out.push(...batch);
    if (batch.length < batchSize) break;
  }
  return out;
}

export async function fetchStartupsCount(filters: StartupSearchFilters): Promise<number> {
  const { count, error } = await fromMarket((relation) =>
    applyStartupSearchFilters(supabase.from(relation).select("id", { count: "exact", head: true }), filters, relation),
  );
  if (error) throw error;
  return count ?? 0;
}

export async function fetchDistinctCountries(): Promise<string[]> {
  const { data, error } = await supabase.rpc("distinct_startup_countries");
  if (error) throw error;
  return ((data ?? []) as Array<{ country: string }>).map((r) => r.country);
}

// Full record (including every funding round) for the Tearsheet modal —
// fetched on demand when a card is opened, since the list view intentionally
// only carries the latest-round summary to keep pages light at 10,000+ rows.
export async function fetchStartupDetail(id: string): Promise<Startup> {
  const { data, error } = await supabase
    .from("startups")
    .select(`
      *, funding_rounds(*),
      sector:sectors!startups_sector_id_fkey(name),
      sub_sectors:startup_sub_sectors(sector:sectors(name))
    `)
    .eq("id", id)
    .single();
  if (error) throw error;
  return data as Startup;
}

/** Flattens Startup.sub_sectors (the raw FK-embed shape) into plain names. */
export function subSectorNames(startup: Pick<Startup, "sub_sectors">): string[] {
  return (startup.sub_sectors ?? [])
    .map((t) => t.sector?.name)
    .filter((name): name is string => Boolean(name));
}

// Fetches a single row from the search view — used to open the tearsheet for
// a linked competitor that isn't in the currently-loaded page of results.
export async function fetchStartupListRowById(id: string): Promise<StartupListRow | null> {
  const { data, error } = await supabase
    .from("startups_search")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as StartupListRow) ?? null;
}

export async function fetchSuggestedPeers(
  startupId: string,
  excludeIds: string[],
  limit = 5,
): Promise<StartupListRow[]> {
  const { data, error } = await supabase.rpc("suggested_startup_peers", {
    p_startup_id: startupId,
    p_exclude_ids: excludeIds,
    p_limit: limit,
  });
  if (error) throw error;
  return (data ?? []) as StartupListRow[];
}

// Phase 7: "companies like this one" for the Lookalikes Drawer. Distinct
// from fetchSuggestedPeers above (which is exact sector+stage match, ranked
// by total_raised, for the Compare modal's "add a peer" suggestions) --
// this is a hybrid pre-filter + real cosine-similarity re-rank against
// startups.embedding. See supabase/migrations/20260927000000.
export interface LookalikeResult extends StartupListRow {
  similarity_pct: number;
}

export async function fetchLookalikes(startupId: string, limit = 6): Promise<LookalikeResult[]> {
  const { data, error } = await supabase.rpc("hybrid_lookalikes", {
    p_startup_id: startupId,
    p_limit: limit,
  });
  if (error) throw error;
  return ((data ?? []) as { peer: StartupListRow; similarity_pct: number }[]).map((row) => ({
    ...row.peer,
    similarity_pct: row.similarity_pct,
  }));
}

// Dual-track scoring: the engine classifies each company's archetype before
// scoring and re-weights the pillars accordingly (see the
// dual_track_scoring migration). Pillar labels come from the response, so
// mature companies show "Scale & Longevity" / "M&A & Backing" automatically.
export type CompanyArchetype = 'venture_backed' | 'mature_private';

export interface AlphaScorePillar {
  label: string;
  weight: number;
  score: number | null;
  valid: boolean;
  detail: {
    // investor_quality
    best_tier?: number | null;
    n_investors?: number;
    n_matched?: number;
    source?: string;
    // team_quality
    prior_exit?: boolean;
    elite_background?: boolean;
    notable_pedigree?: boolean;
    n_people?: number;
    // growth_velocity
    growth_pct?: number;
    earliest_date?: string | null;
    latest_date?: string | null;
    // recency_activity
    days_since?: number | null;
    signal?: 'funding_round' | 'leadership_hire' | 'news' | null;
    most_recent_date?: string | null;
    // media_coverage
    n_recent_articles?: number;
    window_days?: number;
  };
}

// 5-pillar AlphaMap Score model (see supabase/migrations/
// 20260827000000_update_alphamap_score_formula.sql for the full formula).
// archetype/archetype_reasons are informational only — classify_company_
// archetype() no longer drives pillar weights, it's just surfaced as
// context (and is still used independently by PrivateEquity.tsx).
export interface AlphaScore {
  score: number;
  tier: 'A' | 'B' | 'C';
  confidence: 'high' | 'medium' | 'low' | 'none';
  archetype?: CompanyArchetype;
  archetype_reasons?: string[];
  base_score: number;
  macro_adj_pct: number;
  sector_id?: string;
  // true when Investor Quality + Founder & Team Quality were both >= 85 and
  // the safety floor had to raise the final score up to 70.
  safety_floor_applied?: boolean;
  pillars: {
    investor_quality: AlphaScorePillar;
    team_quality: AlphaScorePillar;
    growth_velocity: AlphaScorePillar;
    recency_activity: AlphaScorePillar;
    media_coverage: AlphaScorePillar;
  };
  error?: string;
  reason?: string;
}

export type HeadcountPointType = "registry" | "plan_participants" | "site_stated" | "press_reported" | "observed" | "model_estimate" | "legacy";

export interface HeadcountPoint {
  recorded_date: string;
  employee_count: number;
  /** Absent before migration 20261117000000: shown as legacy (reported, never live). */
  point_type?: HeadcountPointType;
  source_url?: string | null;
  evidence_quote?: string | null;
  measure?: string | null;
  is_lower_bound?: boolean;
  employee_count_max?: number | null;
}

export async function fetchHeadcountHistory(startupId: string): Promise<HeadcountPoint[]> {
  const { data, error } = await supabase
    .from("headcount_history")
    .select("recorded_date, employee_count, point_type, source_url, evidence_quote, measure, is_lower_bound, employee_count_max")
    .eq("startup_id", startupId)
    .order("recorded_date", { ascending: true });
  if (error) {
    // Before the migration the new columns do not exist: the dated counts still show.
    const older = await supabase.from("headcount_history").select("recorded_date, employee_count").eq("startup_id", startupId).order("recorded_date", { ascending: true });
    if (older.error) throw older.error;
    return (older.data ?? []) as HeadcountPoint[];
  }
  return (data ?? []) as HeadcountPoint[];
}

// The hiring section of a profile: startup_hiring (migration 20261029000000)
// reads the company's VERIFIED job boards only (worker/boards.ts) — a board
// whose link to the company is not proven is never shown. has_board = false
// means there is no verified board, and nothing else is shown.
export interface HiringCount { open: number }
export interface StartupHiring {
  has_board: boolean;
  /** A verified board read successfully in the last 72 hours; false = its roles are not shown. */
  fresh: boolean;
  tracking_since: string | null;
  sources: Array<{ provider: string; token: string; verified_by: string | null; last_crawled_at: string | null;
    last_success_at: string | null; fresh: boolean; tracking_since: string | null }>;
  open_roles: number;
  /** First seen in the last 30 days, after the board's first crawl. */
  new_roles_30d: number;
  new_roles_since_tracking: number;
  closed_since_tracking: number;
  /** Open roles whose ATS gives a department (the rest are not counted in by_department). */
  departments_known: number;
  by_department: Array<HiringCount & { department: string }>;
  timeline: Array<{ week: string; open: number; new: number; closed: number }>;
  latest: Array<{ title: string; url: string; department: string | null; location: string | null; first_seen_at: string; is_new: boolean }>;
  seniority: Array<HiringCount & { value: string }>;
  tech: Array<HiringCount & { value: string }>;
}

export async function fetchStartupHiring(startupId: string): Promise<StartupHiring> {
  const { data, error } = await supabase.rpc("startup_hiring", { p_startup_id: startupId });
  if (error) throw error;
  return data as StartupHiring;
}

/** The public page of a job board. */
export function boardUrl(provider: string, token: string): string | null {
  const t = encodeURIComponent(token);
  switch (provider) {
    case "greenhouse": return `https://job-boards.greenhouse.io/${t}`;
    case "lever": return `https://jobs.lever.co/${t}`;
    case "ashby": return `https://jobs.ashbyhq.com/${t}`;
    case "workable": return `https://apply.workable.com/${t}/`;
    // "{slug}/{company_uid}": each part encoded on its own
    case "comeet": return `https://www.comeet.com/jobs/${token.split("/").map(encodeURIComponent).join("/")}`;
    case "smartrecruiters": return `https://jobs.smartrecruiters.com/${t}`;
    case "teamtailor": return `https://${t}.teamtailor.com/jobs`;
    case "personio": return `https://${t}.jobs.personio.de/`;
    case "recruitee": return `https://${t}.recruitee.com/`;
    default: return null;
  }
}

// One AlphaMap Score snapshot per startup per calendar day, written by
// scripts/bulk_enrich_all.ts after each enrichment pass (calculate_
// alphamap_score is a live, memoryless RPC — this table is what gives it a
// timeline). Same shape/query pattern as fetchHeadcountHistory.
export interface ScoreHistoryPoint {
  recorded_date: string;
  score: number;
  tier: string | null;
}

export async function fetchScoreHistory(startupId: string): Promise<ScoreHistoryPoint[]> {
  const { data, error } = await supabase
    .from("alphamap_score_history")
    .select("recorded_date, score, tier")
    .eq("startup_id", startupId)
    .order("recorded_date", { ascending: true });
  if (error) throw error;
  return (data ?? []) as ScoreHistoryPoint[];
}

export async function fetchHfSummary(startupId: string): Promise<HfSummary | null> {
  const { data, error } = await supabase.rpc("company_hf_summary", { p_startup_id: startupId });
  if (error) throw error;
  return (data ?? null) as HfSummary | null;
}

export async function fetchAlphaScore(startupId: string): Promise<AlphaScore | null> {
  const { data, error } = await supabase.rpc('calculate_alphamap_score', { p_startup_id: startupId });
  if (error) {
    console.error(`[AlphaMapEngine] RPC error for startup ${startupId}:`, error);
    throw error;
  }
  const score = data as AlphaScore | null;
  if (score?.error) {
    console.warn(`[AlphaMapEngine] startup ${startupId} returned no score:`, score.error ?? score.reason);
  } else if (score?.pillars) {
    console.log(`[AlphaMapEngine] startup ${startupId} → score=${score.score} tier=${score.tier} confidence=${score.confidence}`, {
      investor_quality:  score.pillars.investor_quality,
      team_quality:      score.pillars.team_quality,
      growth_velocity:   score.pillars.growth_velocity,
      recency_activity:  score.pillars.recency_activity,
      media_coverage:    score.pillars.media_coverage,
    });
  }
  return score;
}

// Phase 5: one batch call for a whole page of results (grid or table),
// instead of the per-card RPC pattern fetchAlphaScore uses above. Ids the
// current user isn't calibrated for (or that have no embedding) simply don't
// come back — callers key results by startup_id and treat a missing entry
// as "still calibrating".
export async function fetchMatchScores(startupIds: string[]): Promise<Map<string, MatchScoreResult>> {
  const map = new Map<string, MatchScoreResult>();
  if (startupIds.length === 0) return map;
  const { data, error } = await supabase.rpc('match_scores_for_startups', { p_startup_ids: startupIds });
  if (error) {
    console.error('[MatchScore] RPC error:', error);
    throw error;
  }
  for (const row of (data ?? []) as MatchScoreResult[]) {
    map.set(row.startup_id, row);
  }
  return map;
}

// ── Deals ─────────────────────────────────────────────────────────────────────
// Maps 1-to-1 with the `deals` table schema.
// deal_type examples: 'Series A', 'Form D (Equity)', 'M&A'

export interface DealRow {
  id: string;
  company_name: string;
  startup_id: string | null;
  deal_date: string;             // ISO date "YYYY-MM-DD"
  amount_raised: number | null;
  target_amount: number | null;
  deal_type: string;
  investors: string[] | null;
  source_url: string | null;
  sector: string | null;
  country: string | null;
  valuation: number | null;
  is_valuation_estimated: boolean;
  created_at: string;
}

export async function fetchDeals(limit = 200): Promise<DealRow[]> {
  const { data, error } = await supabase
    .from("deals")
    .select("*")
    // Rows hidden by 20261020000000 (the ungated legacy SEC import) stay out.
    .is("hidden_reason", null)
    .order("deal_date", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as DealRow[];
}

// ── Investors ─────────────────────────────────────────────────────────────────
// Maps 1-to-1 with the `investors` table schema.

export interface InvestorRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  founded_year: number | null;
  headquarters: string | null;
  fund_size: string | null;
  typical_check_size: string | null;
  portfolio_size: number | null;
  stages: string[];
  sector_allocation: Record<string, number>;
  notable_investments: string[];
  website: string | null;
  tier: number | null;
  updated_at: string;
  // Added by later migrations (pe_firms, investors_enrichment)
  firm_type?: 'vc' | 'pe' | 'growth';
  leadership?: Leader[] | null;
  thesis?: string | null;
  last_enriched_at?: string | null;
  enrichment_confidence?: number | null;
  // Only from the funds read model (view vc_directory)
  sectors?: string[] | null;
  geographies?: string[] | null;
  people_count?: number | null;
  /** null = unknown: more than 30% of the people have no known role, or none were found */
  senior_investors?: number | null;
  /** The id of the old `investors` record this firm IS, when it has one (watchlist entries are kept by that id) */
  legacy_investor_id?: string | null;
  stage_band?: string | null;
  origin_year?: number | null;
  investor_type?: string | null;
}

// Names (lowercased) of investors that appear on a deal in the `deals` feed
// within the last N months — powers the VC directory's "Active (24 mo)"
// filter with real deal data, since investor profile rows carry no deal
// recency of their own.
export async function fetchRecentActiveInvestorNames(months = 24): Promise<Set<string>> {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);
  const { data, error } = await supabase
    .from("deals")
    .select("investors")
    .gte("deal_date", cutoff.toISOString().slice(0, 10))
    .not("investors", "is", null);
  if (error) throw error;
  const names = new Set<string>();
  for (const row of (data ?? []) as Array<{ investors: string[] | null }>) {
    for (const n of row.investors ?? []) {
      const t = n?.trim().toLowerCase();
      if (t) names.add(t);
    }
  }
  return names;
}

/**
 * SEC Form D filings of venture funds that belong to a firm in the directory (deal_feed, kind = fund,
 * investor_id set). Real filings only: the offering and the amount sold are what the filing reports.
 */
export async function fetchVcFundFilings(limit = 3000): Promise<FundFiling[]> {
  const { data, error } = await supabase
    .from("deal_feed")
    .select("investor_id,name,fund_series,deal_date,updated_date,target_amount,amount_raised,source_url")
    .eq("kind", "fund")
    .not("investor_id", "is", null)
    .order("deal_date", { ascending: false })
    .limit(limit);
  if (error) throw error;
  type Row = { investor_id: string; name: string; fund_series: number | null; deal_date: string; updated_date: string | null; target_amount: number | null; amount_raised: number | null; source_url: string | null };
  return ((data ?? []) as Row[]).map((r) => ({
    investorId: r.investor_id, name: r.name, fundSeries: r.fund_series, filedOn: r.deal_date,
    amendedOn: r.updated_date && r.updated_date !== r.deal_date ? r.updated_date : null,
    offering: r.target_amount, sold: r.amount_raised, url: r.source_url,
  }));
}

/** The old directory (table `investors`). Still read by the watchlist and "My area" search, which keep investors by THEIR id; the VC page no longer reads it (see fetchVcDirectory). */
export async function fetchInvestors(): Promise<InvestorRow[]> {
  const { data, error } = await supabase
    .from("investors")
    .select("*")
    .order("portfolio_size", { ascending: false });
  if (error) throw error;
  return (data ?? []) as InvestorRow[];
}

/** The VC page's directory: the funds tables (view `vc_directory`, firms the platform has enriched, with a source and a quote for every value kept in the database only).
 *  `?src=legacy` on the address shows the old directory instead, for comparison. */
export const vcSourceIsLegacy = (): boolean => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("src") === "legacy";
export async function fetchVcDirectory(): Promise<InvestorRow[]> {
  if (vcSourceIsLegacy()) return fetchInvestors();
  const { data, error } = await supabase.from("vc_directory").select("*").order("name", { ascending: true });   // the portfolio count is unknown until the lists are complete, so it cannot order the directory
  if (error) throw error;
  return (data ?? []) as InvestorRow[];
}

// Lightweight name → tier lookup used by the Startup Cap Table tab to grade
// the investors backing a given round (1 = top-tier … 3 = long-tail).
// Keyed by lower-cased/trimmed name to match however funding_rounds.investors
// / lead_investor happen to be capitalized.
export async function fetchInvestorTierMap(): Promise<Map<string, number>> {
  const { data, error } = await supabase.from("investors").select("name, tier");
  if (error) throw error;
  const map = new Map<string, number>();
  for (const row of (data ?? []) as Array<{ name: string; tier: number | null }>) {
    if (row.tier != null) map.set(row.name.trim().toLowerCase(), row.tier);
  }
  return map;
}

export type ContactTopic = "general" | "partnership" | "press" | "support" | "enterprise";

export interface ContactMessageInput {
  name: string;
  email: string;
  topic: ContactTopic;
  message: string;
}

export async function submitContactMessage(input: ContactMessageInput): Promise<void> {
  const res = await fetch(
    `${supabaseUrl}/functions/v1/send-contact-message`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${supabaseAnonKey}`,
      },
      body: JSON.stringify(input),
    },
  );
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
}

// =============================================================================
// Preference engine — Phase 1 (schema + types only; see
// supabase/migrations/20260924000000_preference_engine_phase1.sql)
//
// Read/write helper functions are deliberately not added yet — they land in
// the phase that actually calls them (onboarding UI, Pass/Save wiring, the
// vector batch job), so nothing here sits unused in the meantime.
// =============================================================================

/** One current row per user — their onboarding cold-start answers. The
 * deterministic hard-filter side of personalization (kept separate from
 * UserPreferenceVector, which is the soft/continuous side). */
export type PainPointFocus = "origination" | "deck_processing" | "comps_dd" | "ic_prep";
export type SignalTrigger = "founder_pedigree" | "traction_spikes" | "company_registrations" | "pre_public_funding";

export interface UserMandateDeliveryPrefs {
  push?: boolean;
  digest?: boolean;
  tearsheet_1click?: boolean;
  crm_sync?: boolean;
}

export interface UserMandate {
  user_id: string;
  // Free text, validated app-side against the same vocabularies Startups.tsx
  // already filters on (stage steps, the `sectors` table, country list) —
  // not DB-enforced, same convention as startups.tags.
  stages: string[];
  sectors: string[];
  geographies: string[];
  pain_point_focus: PainPointFocus | null;
  signal_triggers: SignalTrigger[];
  delivery_prefs: UserMandateDeliveryPrefs;
  /** New-company alerts: false = every one, true = only those matching this mandate + watchlist. */
  alerts_filtered?: boolean;
  updated_at: string;
}

/** Append-only explicit + implicit signal log — source data for the (later)
 * user_preference_vectors batch recompute. Never updated or deleted. */
export type InteractionActionType = "pass" | "save" | "tearsheet_summary" | "crm_sync" | "lookalikes_view" | "tearsheet_pdf";
export type PassReason = "sector" | "stage" | "valuation" | "team";
export type TearsheetTabId = "overview" | "funding" | "captable" | "talent" | "competitors" | "acquisitions" | "news";

export interface UserInteraction {
  id: string;
  user_id: string;
  startup_id: string;
  action_type: InteractionActionType;
  /** Only set when action_type === "pass". */
  pass_reason: PassReason | null;
  /** Only set when action_type === "tearsheet_summary" — one row per
   * tearsheet close, flushed client-side, never one row per hover/section. */
  tabs_visited: TearsheetTabId[] | null;
  total_active_seconds: number | null;
  created_at: string;
}

/** The derived preference-embedding artifact: one row per user, recomputed
 * periodically by a batch job (later phase) from user_interactions +
 * watchlist_items. Never written directly by the client — the embedding
 * itself isn't exposed here since there's no client use case for the raw
 * 768-dim vector yet, only the metadata needed to gate the UI. */
export interface UserPreferenceVectorMeta {
  user_id: string;
  /** Gates the UI: below some minimum, show "still calibrating" rather than
   * a misleadingly confident match percentage. */
  signal_count: number;
  updated_at: string;
}

/** Phase 5: one startup's personalized match score, as returned by
 * match_scores_for_startups(). The RPC itself withholds rows below its
 * signal_count threshold — a startup id with no corresponding result should
 * be rendered as "still calibrating", never as a 0% match. */
export interface MatchScoreResult {
  startup_id: string;
  match_pct: number;
  signal_count: number;
}

/** My Area recommendations feed row — see top_thesis_matches RPC. */
export interface ThesisMatch {
  startup_id: string;
  match_pct: number;
  signal_count: number;
  is_new: boolean;
}

/**
 * My Area / Thesis Matches: the signed-in user's top-N startups by fit to
 * their preference vector, excluding anything already watchlisted or passed
 * on (see 20261001000000_top_thesis_matches_rpc.sql). An EMPTY array here
 * means "still calibrating" whenever the caller has fewer than 3 signals —
 * same convention as fetchMatchScores, never render it as "no matches".
 */
export async function fetchTopThesisMatches(limit = 20, newWithinDays = 14): Promise<ThesisMatch[]> {
  const { data, error } = await supabase.rpc('top_thesis_matches', {
    p_limit: limit,
    p_new_within_days: newWithinDays,
  });
  if (error) throw error;
  return (data ?? []) as ThesisMatch[];
}

/**
 * The signed-in user's own preference-vector signal_count, or 0 if the row
 * doesn't exist yet (never saved anything). RLS scopes this to exactly one
 * possible row (the caller's own), so no user_id filter is needed here.
 *
 * Needed because top_thesis_matches returns an EMPTY array in two genuinely
 * different situations — "still calibrating" (signal_count < 3) and
 * "calibrated, but truly nothing matches right now" — which the client must
 * render differently. This is the only way to tell them apart from a LIST
 * endpoint (fetchMatchScores' per-id convention doesn't apply: there are no
 * ids to check here).
 */
export async function fetchPreferenceSignalCount(): Promise<number> {
  const { data, error } = await supabase.from("user_preference_vectors").select("signal_count").maybeSingle();
  if (error) throw error;
  return data?.signal_count ?? 0;
}

/** Resolves a list of startup ids to full display rows, same shape as the
 * Private Market grid. Used wherever a feature only has ids to start from
 * (My Area's Thesis Matches, the Watchlist's own id list). */
export async function fetchStartupsByIds(ids: string[]): Promise<StartupListRow[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase.from("startups_search").select("*").in("id", ids);
  if (error) throw error;
  return (data ?? []) as StartupListRow[];
}

/** Per-user generic outbound webhook target (v1 CRM sync). */
export interface UserWebhook {
  id: string;
  user_id: string;
  target_url: string;
  secret: string;
  enabled: boolean;
  created_at: string;
}

// ── Phase 9: CRM Webhook Engine ──────────────────────────────────────────────
// user_webhooks is fully owner-CRUD via RLS (see
// supabase/migrations/20260924000000_preference_engine_phase1.sql), so these
// are thin wrappers, not RPCs -- the actual HMAC signing and delivery happen
// server-side in the crm-webhook-sync Edge Function, never in the browser
// (a client-computed signature could be forged by anyone with devtools, and
// an arbitrary third-party CRM URL won't have CORS headers for a direct
// browser fetch anyway).

export async function fetchUserWebhook(): Promise<UserWebhook | null> {
  const { data, error } = await supabase.from("user_webhooks").select("*").maybeSingle();
  if (error) throw error;
  return (data as UserWebhook) ?? null;
}

export interface UpsertWebhookInput {
  target_url: string;
  secret: string;
  enabled: boolean;
}

// onConflict: "user_id" relies on the UNIQUE constraint added in
// 20260929000000_user_webhooks_unique_per_user.sql -- without it, two
// quick Save clicks could otherwise create two rows for the same user.
export async function upsertUserWebhook(input: UpsertWebhookInput): Promise<void> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) throw new Error("Not signed in");

  const { error } = await supabase
    .from("user_webhooks")
    .upsert(
      { user_id: userId, target_url: input.target_url, secret: input.secret, enabled: input.enabled },
      { onConflict: "user_id" },
    );
  if (error) throw error;
}

// Cryptographically random signing secret (crypto.getRandomValues, never
// Math.random()) -- this is what the user pastes into their receiving
// endpoint to verify the HMAC signature on every synced payload.
export function generateWebhookSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// supabase-js surfaces a non-2xx Edge Function response as a generic
// FunctionsHttpError -- the actual { error: "..." } JSON body the function
// sent has to be read back off error.context. Same pattern as
// extractFunctionsError in src/lib/publicMarket.ts (not shared/exported
// there either -- small enough not to be worth a cross-file utility).
async function extractCrmSyncError(error: unknown, fallback: string): Promise<string> {
  try {
    const ctx = (error as { context?: Response })?.context;
    if (ctx && typeof ctx.json === "function") {
      const body = await ctx.clone().json();
      if (body && typeof body.error === "string") return body.error;
    }
  } catch {
    /* fall through to the generic message below */
  }
  if (error instanceof Error) return error.message;
  return fallback;
}

// `error` is always present (null on success) rather than a discriminated
// `{ ok: true } | { ok: false; error }` union -- this project runs with
// `strict: false` (see tsconfig.json), and TypeScript's control-flow
// narrowing for a boolean-only discriminant doesn't fully apply without
// strictNullChecks, so `if (result.ok) {} else { result.error }` would
// otherwise fail to type-check on the else branch.
export interface CrmSyncOutcome {
  ok: boolean;
  error: string | null;
}

export async function syncStartupToCrm(startupId: string): Promise<CrmSyncOutcome> {
  const { error } = await supabase.functions.invoke("crm-webhook-sync", {
    method: "POST",
    body: { startup_id: startupId },
  });
  if (error) return { ok: false, error: await extractCrmSyncError(error, "Sync failed") };
  return { ok: true, error: null };
}

export async function sendCrmTestEvent(): Promise<CrmSyncOutcome> {
  const { error } = await supabase.functions.invoke("crm-webhook-sync", {
    method: "POST",
    body: { test: true },
  });
  if (error) return { ok: false, error: await extractCrmSyncError(error, "Test event failed") };
  return { ok: true, error: null };
}

/** In-app alert backing TopNav's bell — currently a decorative static dot
 * with no data behind it. Client can read its own and mark read; rows are
 * otherwise only ever created by a service-role alert-matching job. */
export interface Notification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

// ── Phase 10: Notification Bell ──────────────────────────────────────────────
// Client can only ever read/mark-read its own rows (notifications_select_own /
// notifications_update_own) -- creation is service-role/trigger-only (see
// 20260930000000_notification_bell_wiring.sql for the one thing that writes
// a row today: a welcome notification on onboarding completion).

export async function fetchNotifications(limit = 20): Promise<Notification[]> {
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as Notification[];
}

// head:true -- a count only, no rows fetched -- cheap enough to poll.
export async function fetchUnreadNotificationCount(): Promise<number> {
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  if (error) throw error;
  return count ?? 0;
}

export async function markNotificationRead(id: string): Promise<void> {
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

export async function markAllNotificationsRead(): Promise<void> {
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);
  if (error) throw error;
}

/** The signed-in user's onboarding mandate, or null if they haven't
 * completed (or skipped) onboarding yet. */
export async function fetchUserMandate(): Promise<UserMandate | null> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return null;

  const { data, error } = await supabase
    .from("user_mandates")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data as UserMandate | null;
}

/** Creates or updates the signed-in user's mandate row (one row per user —
 * "Skip for now" calls this with all-empty defaults so requireOnboarding
 * never asks again, same as a fully completed questionnaire would). */
export async function upsertUserMandate(
  input: Partial<Omit<UserMandate, "user_id" | "updated_at">>,
): Promise<void> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) throw new Error("Not signed in");

  const { error } = await supabase.from("user_mandates").upsert({
    user_id: userId,
    stages: input.stages ?? [],
    sectors: input.sectors ?? [],
    geographies: input.geographies ?? [],
    pain_point_focus: input.pain_point_focus ?? null,
    signal_triggers: input.signal_triggers ?? [],
    delivery_prefs: input.delivery_prefs ?? {},
  });
  if (error) throw error;
}

// ── Phase 3: explicit interaction logging (Pass/Save) ────────────────────────

export interface LogInteractionInput {
  startup_id: string;
  action_type: InteractionActionType;
  /** Only meaningful for action_type === "pass". */
  pass_reason?: PassReason;
  /** Only meaningful for action_type === "tearsheet_summary" (a later phase). */
  tabs_visited?: TearsheetTabId[];
  total_active_seconds?: number;
}

/** Writes one row to the append-only user_interactions log. Never updated or
 * deleted afterward — see supabase/migrations/20260924000000. */
export async function logInteraction(input: LogInteractionInput): Promise<void> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) throw new Error("Not signed in");

  const { error } = await supabase.from("user_interactions").insert({
    user_id: userId,
    startup_id: input.startup_id,
    action_type: input.action_type,
    pass_reason: input.pass_reason ?? null,
    tabs_visited: input.tabs_visited ?? null,
    total_active_seconds: input.total_active_seconds ?? null,
  });
  if (error) throw error;
}

/** Every startup_id the signed-in user has ever passed on — used to
 * permanently exclude them from the Private Market page's results (a pass is
 * "never show me this again", not "hide for this session"). Returns an empty
 * array for a signed-out caller rather than throwing, matching
 * fetchUserMandate's behavior. */
export async function fetchPassedStartupIds(): Promise<string[]> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return [];

  const { data, error } = await supabase
    .from("user_interactions")
    .select("startup_id")
    .eq("user_id", userId)
    .eq("action_type", "pass");
  if (error) throw error;
  return Array.from(new Set((data ?? []).map((r) => r.startup_id as string)));
}

// ─── Admin: company review queue (company_candidates, 20261016000000) ───────
// Candidates are readable only by admins (RLS through is_app_admin()), and
// approve/reject are RPCs that check the same thing server-side — the client
// gate below only decides what to show.


/** True when the signed-in user is in app_admins. False when signed out or on any error. */
export async function isAppAdmin(): Promise<boolean> {
  const { data, error } = await supabase.rpc("is_app_admin");
  if (error) return false;
  return data === true;
}

export async function fetchCompanyCandidates(opts: {
  status: CandidateStatus;
  source?: CandidateSource | "all";
  limit?: number;
  offset?: number;
}): Promise<CompanyCandidate[]> {
  const limit = opts.limit ?? 50;
  const offset = opts.offset ?? 0;
  let q = supabase
    .from("company_candidates")
    .select("*")
    .eq("status", opts.status)
    // Alert tier first (those reach users), then newest.
    .order("gate_tier", { ascending: true })
    .order(opts.status === "pending" ? "first_seen_at" : opts.status === "watching" ? "watch_started_at" : "reviewed_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (opts.source && opts.source !== "all") q = q.eq("source", opts.source);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as CompanyCandidate[];
}

/** Pending candidates — for the badge in the account menu. */
export async function countPendingCandidates(): Promise<number> {
  const { count, error } = await supabase
    .from("company_candidates")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  if (error) throw error;
  return count ?? 0;
}

/** Creates the company (or links an existing one) and returns its startups id. */
export async function approveCompanyCandidate(id: string, note?: string): Promise<string> {
  const { data, error } = await supabase.rpc("approve_company_candidate", { p_candidate_id: id, p_note: note ?? null });
  if (error) throw error;
  return data as string;
}

export async function rejectCompanyCandidate(id: string, note?: string): Promise<void> {
  const { error } = await supabase.rpc("reject_company_candidate", { p_candidate_id: id, p_note: note ?? null });
  if (error) throw error;
}

/**
 * What the analyst's recommendation was when the owner decided (record_candidate_recommendation,
 * 20261206000000): the basis for comparing recommendation with decision. Best effort.
 */
export async function recordCandidateRecommendation(id: string, verdict: string, rules: string[]): Promise<void> {
  const { error } = await supabase.rpc("record_candidate_recommendation", { p_candidate_id: id, p_verdict: verdict, p_rules: rules });
  if (error) throw error;
}

// ─── Admin: companies from users' checks (check_promotions, 20261025000000) ──
// The research itself (check_promotions.collected) stays out of these reads:
// the card shows the check's own profile.

const PROMOTION_COLUMNS =
  "id, check_id, kind, diff, status, startup_id, reviewed_at, review_note, error, created_at, " +
  "check:company_checks(id, input, identity, gate, result, progress, created_at)";

export async function fetchCheckPromotions(opts: { tab: PromotionTab; limit: number; offset: number }): Promise<CheckPromotion[]> {
  const { data, error } = await supabase
    .from("check_promotions")
    .select(PROMOTION_COLUMNS)
    .in("status", TAB_STATUSES[opts.tab])
    .order(opts.tab === "pending" ? "created_at" : "updated_at", { ascending: opts.tab === "pending" })
    .range(opts.offset, opts.offset + opts.limit - 1);
  if (error) throw error;
  return (data ?? []) as unknown as CheckPromotion[];
}

/** Pending proposals — added to the account menu's review badge. */
export async function countPendingPromotions(): Promise<number> {
  const { count, error } = await supabase.from("check_promotions").select("id", { count: "exact", head: true }).eq("status", "pending");
  if (error) throw error;
  return count ?? 0;
}

/** Hands it to the worker, which writes it by enrichment v2's rules. */
export async function approveCheckPromotion(id: string, note?: string): Promise<void> {
  const { error } = await supabase.rpc("approve_check_promotion", { p_id: id, p_note: note ?? null });
  if (error) throw error;
}

export async function rejectCheckPromotion(id: string, note?: string): Promise<void> {
  const { error } = await supabase.rpc("reject_check_promotion", { p_id: id, p_note: note ?? null });
  if (error) throw error;
}

// ─── New-company alerts (20261017000000) ─────────────────────────────────────

/** The read-only preview a new-company alert links to. null = not found or not visible to this user. */
export async function fetchCandidatePreview(id: string): Promise<CandidatePreview | null> {
  const { data, error } = await supabase.rpc("get_candidate_preview", { p_candidate_id: id });
  if (error) throw error;
  return (data as CandidatePreview | null) ?? null;
}

/** The "only companies that match me" toggle. It filters by the onboarding
 * questionnaire, so it exists only once the user has a mandate row — creating
 * one here would also mark onboarding as done (requireOnboarding). */
export async function fetchAlertsFilter(): Promise<{ hasMandate: boolean; filtered: boolean }> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return { hasMandate: false, filtered: false };
  const { data, error } = await supabase
    .from("user_mandates")
    .select("alerts_filtered")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return { hasMandate: !!data, filtered: data?.alerts_filtered === true };
}

export async function setAlertsFiltered(on: boolean): Promise<void> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) throw new Error("Not signed in");
  const { error } = await supabase
    .from("user_mandates")
    .update({ alerts_filtered: on })
    .eq("user_id", userId);
  if (error) throw error;
}

// ─── Deal Flow: the gated SEC feed (deal_feed view, 20261020000000) ─────────

export interface DealFeedFilters {
  /** Sectors as deal_feed names them (company deals). */
  sectors?: string[];
  /** Filed within this many days of today. */
  filedWithinDays?: number;
  /** Filed after this date (YYYY-MM-DD), for "new since your last visit". */
  filedAfter?: string;
  /** Amount sold, whole USD. */
  soldMin?: number;
  soldMax?: number;
  status?: "verified" | "unreviewed";
  /** Only deals of these watchlisted companies (company deals) or firms (fund deals). An empty list matches nothing. */
  followIds?: string[];
}

export interface DealFeedQuery extends DealFeedFilters {
  kind: DealKind;
  search?: string;
  sort: DealSort;
  ascending: boolean;
  limit: number;
  offset: number;
}

// The filters of the redesigned page. Each one is a plain column of deal_feed, so a query without any
// of them is exactly the query the page has always made.
function applyDealFeedFilters<T>(query: T, kind: DealKind, f: DealFeedFilters): T {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q: any = query;
  if (f.sectors && f.sectors.length > 0) q = q.in("sector", f.sectors);
  if (f.filedWithinDays != null) q = q.gte("deal_date", filedCutoff(f.filedWithinDays));
  if (f.filedAfter) q = q.gt("deal_date", f.filedAfter);
  if (f.soldMin != null) q = q.gte("amount_raised", f.soldMin);
  if (f.soldMax != null) q = q.lte("amount_raised", f.soldMax);
  if (f.status) q = q.eq("review_status", f.status);
  if (f.followIds) q = q.in(kind === "fund" ? "investor_id" : "startup_id", f.followIds.length > 0 ? f.followIds : [NO_MATCH_ID]);
  return q as T;
}

function dealFeedSelect(q: Omit<DealFeedQuery, "limit" | "offset">, count: boolean) {
  let query = supabase
    .from("deal_feed")
    .select("*", count ? { count: "exact" } : undefined)
    .eq("kind", q.kind)
    .order(q.sort, { ascending: q.ascending, nullsFirst: false })
    .order("id", { ascending: true });   // stable pages when the sort key ties
  const term = sanitizeSearch(q.search ?? "");
  if (term) {
    query = q.kind === "fund"
      ? query.or(`name.ilike.*${term}*,firm_name.ilike.*${term}*`)
      : query.ilike("name", `*${term}*`);
  }
  return applyDealFeedFilters(query, q.kind, q);
}

/** How many deals match, without fetching them (the "new since your last visit" count). */
export async function fetchDealFeedCount(q: { kind: DealKind; search?: string } & DealFeedFilters): Promise<number> {
  let query = supabase.from("deal_feed").select("id", { count: "exact", head: true }).eq("kind", q.kind);
  const term = sanitizeSearch(q.search ?? "");
  if (term) {
    query = q.kind === "fund"
      ? query.or(`name.ilike.*${term}*,firm_name.ilike.*${term}*`)
      : query.ilike("name", `*${term}*`);
  }
  const { count, error } = await applyDealFeedFilters(query, q.kind, q);
  if (error) throw error;
  return count ?? 0;
}

/** One page of the feed plus the total matching the filters. */
export async function fetchDealFeed(q: DealFeedQuery): Promise<{ rows: DealFeedRow[]; total: number }> {
  const { data, error, count } = await dealFeedSelect(q, true).range(q.offset, q.offset + q.limit - 1);
  if (error) throw error;
  return { rows: (data ?? []) as DealFeedRow[], total: count ?? 0 };
}

/** Every row matching the filters, for export — paged under PostgREST's 1,000-row cap, up to `max`. */
export async function fetchDealFeedForExport(q: Omit<DealFeedQuery, "limit" | "offset">, max = 5000): Promise<DealFeedRow[]> {
  const out: DealFeedRow[] = [];
  for (let offset = 0; offset < max; offset += 1000) {
    const { data, error } = await dealFeedSelect(q, false).range(offset, Math.min(offset + 1000, max) - 1);
    if (error) throw error;
    out.push(...((data ?? []) as DealFeedRow[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Headline numbers over the whole feed of one kind. */
export async function fetchDealFeedStats(kind: DealKind): Promise<DealFeedStats> {
  const { data, error } = await supabase.rpc("deal_feed_stats", { p_kind: kind });
  if (error) throw error;
  return data as DealFeedStats;
}

// ── Check a company (company_checks; the company-check Edge Function) ────────
// Types and pure helpers in ./companyCheck.ts.

async function callCompanyCheck<T>(body: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new CheckRequestError({ status: 401, message: "Sign in to check a company." });
  let res: Response;
  try {
    res = await fetch(`${supabaseUrl}/functions/v1/company-check`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: supabaseAnonKey },
      body: JSON.stringify(body),
    });
  } catch {
    throw new CheckRequestError({ status: 0, message: "Could not reach AlphaMap. Check your connection and try again." });
  }
  const payload = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) {
    throw new CheckRequestError({
      status: res.status,
      message: typeof payload.error === "string" ? payload.error : `Request failed (${res.status}).`,
      fields: payload.fields as Record<string, string> | undefined,
      reason: payload.reason as string | undefined,
    });
  }
  return payload as T;
}

/** Step 1: find the company (or match one already in AlphaMap). Not charged. */
export function identifyCompany(input: Partial<CheckFormValues>): Promise<IdentifyResponse> {
  return callCompanyCheck<IdentifyResponse>({ action: "identify", input });
}

/** Step 2: the user's answer — a candidate's index, or "none" to use what they typed. */
export function confirmCompanyCheck(checkId: string, choice: number | "none"): Promise<ConfirmResponse> {
  return callCompanyCheck<ConfirmResponse>({ action: "confirm", check_id: checkId, choice });
}

/** May this AlphaMap company be deepened, and would it be free? (read only) */
export function deepenStatus(startupId: string): Promise<DeepenStatus> {
  return callCompanyCheck<DeepenStatus>({ action: "deepen_status", startup_id: startupId });
}

/** "Deepen this profile": queues v2's research on a company already in AlphaMap. */
export function deepenProfile(startupId: string): Promise<{ status: "queued"; check_id: string; free?: boolean }> {
  return callCompanyCheck({ action: "deepen", startup_id: startupId });
}

/** Abandon a check that has not started (own rows only, enforced in SQL). */
export async function cancelCompanyCheck(checkId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("cancel_company_check", { p_id: checkId });
  if (error) throw error;
  return data === true;
}

const CHECK_COLUMNS = "id, status, phase, kind, input, candidates, identity, gate, result, progress, matched_startup_id, error, created_at, finished_at";

export async function fetchCompanyCheck(checkId: string): Promise<CompanyCheckRow | null> {
  const { data, error } = await supabase.from("company_checks").select(CHECK_COLUMNS).eq("id", checkId).maybeSingle();
  if (error && error.code !== "22P02") throw error;   // 22P02: not a uuid -> not found
  return (data as CompanyCheckRow | null) ?? null;
}

/** The signed-in user's checks, newest first (RLS: their own only). */
export async function fetchMyCompanyChecks(limit = 50): Promise<CompanyCheckRow[]> {
  const { data, error } = await supabase.from("company_checks").select(CHECK_COLUMNS)
    .neq("status", "cancelled").order("created_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return (data ?? []) as CompanyCheckRow[];
}

// ── CRM (crm_companies / crm_deal_terms / crm_documents; private by RLS) ─────
// Types and pure helpers in ./crm.ts.

const CRM_COLUMNS = "*, startup:startups(id, name, website, country), check:company_checks(id, status, phase)";

export async function fetchCrmCompanies(): Promise<CrmCompany[]> {
  const { data, error } = await supabase.from("crm_companies").select(CRM_COLUMNS).order("updated_at", { ascending: false }).limit(500);
  if (error) throw error;
  return (data ?? []) as CrmCompany[];
}

export async function fetchCrmCompany(id: string): Promise<{ company: CrmCompany; terms: DealTerm[]; documents: CrmDocument[] } | null> {
  const [c, t, d] = await Promise.all([
    supabase.from("crm_companies").select(CRM_COLUMNS).eq("id", id).maybeSingle(),
    supabase.from("crm_deal_terms").select("*").eq("crm_company_id", id).order("invested_on", { ascending: false, nullsFirst: false }),
    supabase.from("crm_documents").select("*").eq("crm_company_id", id).order("created_at", { ascending: false }),
  ]);
  if (c.error && c.error.code !== "22P02") throw c.error;
  if (!c.data) return null;
  if (t.error) throw t.error;
  if (d.error) throw d.error;
  return { company: c.data as CrmCompany, terms: (t.data ?? []) as DealTerm[], documents: (d.data ?? []) as CrmDocument[] };
}

/** Add an AlphaMap company (or a name without one). An existing entry for the same company is returned instead. */
export async function addCrmCompany(input: { startupId?: string | null; name: string; website?: string | null }): Promise<string> {
  if (input.startupId) {
    const { data: existing } = await supabase.from("crm_companies").select("id").eq("startup_id", input.startupId).maybeSingle();
    if (existing) return (existing as { id: string }).id;
  }
  const { data, error } = await supabase.from("crm_companies")
    .insert({ startup_id: input.startupId ?? null, name: input.name.trim().slice(0, 200), website: input.website ?? null })
    .select("id").single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export type CrmCompanyPatch = Partial<Pick<CrmCompany, "stage" | "notes" | "tags" | "next_step" | "next_step_date">>;

export async function updateCrmCompany(id: string, patch: CrmCompanyPatch): Promise<void> {
  const { error } = await supabase.from("crm_companies").update(patch).eq("id", id);
  if (error) throw error;
}

/** Removes the company from the CRM, its files first (the database row cascade cannot delete Storage files). */
export async function deleteCrmCompany(id: string): Promise<void> {
  const { data: docs, error: dErr } = await supabase.from("crm_documents").select("storage_path").eq("crm_company_id", id);
  if (dErr) throw dErr;
  const paths = ((docs ?? []) as Array<{ storage_path: string }>).map((d) => d.storage_path);
  if (paths.length) {
    const { error: sErr } = await supabase.storage.from("crm-documents").remove(paths);
    if (sErr) throw sErr;
  }
  const { error } = await supabase.from("crm_companies").delete().eq("id", id);
  if (error) throw error;
}

export type DealTermInput = Omit<DealTerm, "id" | "crm_company_id" | "created_at">;

export async function saveDealTerm(crmCompanyId: string, term: DealTermInput, id?: string): Promise<void> {
  const { error } = id
    ? await supabase.from("crm_deal_terms").update(term).eq("id", id)
    : await supabase.from("crm_deal_terms").insert({ ...term, crm_company_id: crmCompanyId });
  if (error) throw error;
}

export async function deleteDealTerm(id: string): Promise<void> {
  const { error } = await supabase.from("crm_deal_terms").delete().eq("id", id);
  if (error) throw error;
}

export async function uploadCrmDocument(crmCompanyId: string, file: File): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) throw new Error("Sign in to upload documents.");
  const path = documentPath(userId, crmCompanyId, file.name);
  const { error: upErr } = await supabase.storage.from("crm-documents").upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (upErr) throw upErr;
  const { error } = await supabase.from("crm_documents").insert({
    crm_company_id: crmCompanyId, file_name: file.name.slice(0, 255), storage_path: path, size_bytes: file.size, mime_type: file.type || null,
  });
  if (error) {
    await supabase.storage.from("crm-documents").remove([path]);   // no orphan file
    throw error;
  }
}

/** A short-lived link to the user's own file. */
export async function crmDocumentUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from("crm-documents").createSignedUrl(path, 60);
  if (error || !data?.signedUrl) throw error ?? new Error("Could not open the file.");
  return data.signedUrl;
}

export async function deleteCrmDocument(doc: Pick<CrmDocument, "id" | "storage_path">): Promise<void> {
  const { error: sErr } = await supabase.storage.from("crm-documents").remove([doc.storage_path]);
  if (sErr) throw sErr;
  const { error } = await supabase.from("crm_documents").delete().eq("id", doc.id);
  if (error) throw error;
}
