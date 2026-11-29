import { useTranslation } from "react-i18next";
import { formatOriginal } from "../../../lib/enrichment/currency";
import { officesLabel } from "../../lib/offices";
import { stageLabel, sectorLabel, roundTypeLabel, SECTOR_TAXONOMY, PARENT_BY_SUB_SECTOR, STAGE_STEPS, type StageStep } from "../../lib/taxonomy";
import { resolveUiV2 } from "../../lib/uiFlag";
import { useIsMobile } from "../components/ui/use-mobile";
import {
  EMPTY_RANGE, buildChips, normalizeRange, rangeIsActive, stageRounds, nextSort,
  type MoneyRange, type StageChoice, type StartupSort, type StartupSortKey,
} from "../../lib/startupFilters";
import { FilterBar, FilterChips } from "../components/startups/FilterBar";
import { FilterDrawer } from "../components/startups/FilterDrawer";
import { StartupsTable, SelectionBar } from "../components/startups/StartupsTable";
import { TearsheetHeader } from "../components/startups/TearsheetHeader";
import { companyPermalinkPath } from "../../lib/companyLink";
import type { FilterActions, FilterState } from "../components/startups/filterTypes";
import { equityRaised, debtRaised, capitalKind } from "../../lib/capital";
import { visiblePatents } from "../../lib/patentList";
import { visibleCompetitors, splitCompetitors } from "../../lib/competitors";
import React, { useState, useEffect, useRef, useMemo } from "react";
import { useSearchParams, useNavigate, Link } from "react-router";
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip as ReTooltip,
  ResponsiveContainer, Cell, ScatterChart, Scatter, Legend as ReLegend,
} from "recharts";
import { headcountSeries, pointValueText, type ChartPoint } from "../../lib/headcountSeries";
import { Layout } from "../components/Layout";
import { LinkedInBadge } from "../components/LinkedInBadge";
import { HoverCard, HoverCardTrigger, HoverCardContent } from "../components/ui/hover-card";
import { SideFilterLayout, FilterAccordion, FilterBadge, StepSlider, QuickQuestionsMenu, ExportMenu } from "../components/SideFilterLayout";
import { CompanyLogo } from "../components/CompanyLogo";
import { DeepenProfileButton } from "../components/DeepenProfileButton";
import { HiringSection } from "../components/HiringSection";
import { CheckCompanyDialog } from "../components/CheckCompanyDialog";
import { emptyCheckForm } from "../../lib/companyCheck";
import { useBackClose } from "../../lib/hardwareBack";
import { ProductTour, type TourStep } from "../components/ProductTour";
import {
  Plus, Globe, Loader2, Search, X, MapPin, Calendar, Users,
  DollarSign, Rocket, AlertCircle, CheckCircle2,
  TrendingUp, TrendingDown, Minus,
  UserRound, LayoutGrid, List,
  ChevronDown, ChevronLeft, ChevronRight, Building2, CheckSquare, Square,
  GitCompare, Clock, Briefcase, Zap, Info, Activity, BarChart2, ChevronUp,
  SlidersHorizontal, Award, Eye, HelpCircle,
  Linkedin, Facebook, Instagram, Newspaper, Layers, ExternalLink,
  Star, XCircle, Sparkles, Download, Webhook,
  ScanSearch,
} from "lucide-react";
import {
  fetchAlphaScore, fetchHeadcountHistory, fetchInvestorTierMap,
  fetchStartupsPage, fetchStartupsCount, fetchStartupsForExport, EXPORT_ROW_CAP, fetchDistinctCountries, fetchStartupDetail,
  fetchSuggestedPeers, fetchStartupListRowById, fetchScoreHistory, fetchArticleImage, STARTUPS_PAGE_SIZE, subSectorNames,
  fetchUserMandate, logInteraction, fetchPassedStartupIds, fetchMatchScores, fetchLookalikes,
  fetchUserWebhook, syncStartupToCrm, fetchHfSummary,
  type Startup, type FundingRound, type RoundType, type AlphaScore, type HeadcountPoint,
  type StartupListRow, type StartupSearchFilters, type ScoreHistoryPoint,
  type NewsItem, type PassReason, type MatchScoreResult, type LookalikeResult,
} from "../../lib/supabase";
import { hfHeadline, hfHasTrend, hfOrgUrl, type HfSummary } from "../../lib/hfSummary";
import { useWatchlistMembership, addToWatchlist, removeFromWatchlist, watchlistErrorMessage } from "../../lib/watchlist";
import { exportRows, type ExportColumn, type ExportFormat } from "../../lib/exportData";
import { originFacts, type OriginFacts } from "../../lib/origin";
import { cleanNarrative } from "../../../lib/enrichment/narrative";

// ── Helpers ───────────────────────────────────────────────────────────────────

// Supabase/PostgREST errors are plain { message, details, hint, code } objects,
// not `Error` instances — a naive `instanceof Error` check misses them and
// falls back to a useless "Unknown error", hiding exactly the detail (e.g. a
// missing column/view) needed to diagnose a failed query.
function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string") {
    return (err as { message: string }).message;
  }
  return "Unknown error";
}

const STARTUP_EXPORT_COLUMNS: ExportColumn<StartupListRow>[] = [
  { label: "Name",              value: (s) => s.name },
  { label: "Website",           value: (s) => s.website ?? "" },
  { label: "Sector",            value: (s) => s.sector_parent ?? "" },
  { label: "Sub-Sectors",       value: (s) => (s.sub_sector_names ?? []).join("; ") },
  { label: "Industry",          value: (s) => s.industry ?? "" },
  { label: "Country",           value: (s) => s.country ?? "" },
  { label: "City",              value: (s) => s.city ?? "" },
  { label: "Founded Year",      value: (s) => s.founded_year ?? "" },
  { label: "Employees",         value: (s) => s.employee_count ?? "" },
  { label: "Growth Trend",      value: (s) => s.growth_trend ?? "" },
  { label: "Latest Round Type", value: (s) => s.latest_round_type ?? "" },
  { label: "Latest Valuation",  value: (s) => s.latest_valuation ?? "" },
  { label: "Latest Round Date", value: (s) => s.latest_round_date ?? "" },
  { label: "Total Raised",      value: (s) => s.total_raised },
  { label: "Completeness Score", value: (s) => s.completeness_score },
];

// "<UNKNOWN>", "N/A" and similar written into city/country by older
// pipeline runs are placeholders, not places — never displayed.
const PLACE_PLACEHOLDER_RE = /^\s*<?\s*(unknown|n\/?a|none|null|undefined|tbd|-|—)\s*>?\s*$/i;
function placeLabel(city: string | null | undefined, country: string | null | undefined): string | null {
  const parts = [city, country].filter((p): p is string => !!p && !PLACE_PLACEHOLDER_RE.test(p));
  return parts.length > 0 ? parts.join(", ") : null;
}

/** "Founded in Israel · R&D centre in Israel" — only what adds to the HQ (src/lib/origin.ts). */
function originNote(o: OriginFacts, t: (k: string, o?: Record<string, unknown>) => string): string | null {
  const parts = [
    o.foundedIn ? t("startups.origin.foundedIn", { country: o.foundedIn }) : null,
    o.rndInIsrael ? t("startups.origin.rndInIsrael") : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

function fmt(usd: number | null | undefined): string {
  if (!usd) return "—";
  if (usd >= 1e9) return `$${(usd / 1e9).toFixed(1)}B`;
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(0)}M`;
  if (usd >= 1e3) return `$${(usd / 1e3).toFixed(0)}K`;
  return `$${usd}`;
}
function fmtM(usd: number): string {
  if (usd >= 1000) return `$${(usd / 1000).toFixed(1)}B`;
  if (usd >= 1)    return `$${usd.toFixed(0)}M`;
  return `$${(usd * 1000).toFixed(0)}K`;
}
function fmtEmp(n: number | null): string {
  if (!n) return "—";
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}
// "120 (51-200)" when both an exact count and a range are known; the range
// alone when only that's known; the plain count (or "—") otherwise.
/** An acquired company shows "Acquired" where the stage badge would be (owner, round 10): the status of the record, not its last funding round. */
const ACQUIRED_BADGE_STYLE = "bg-slate-800 text-white";
function acquiredBadge(s: { status?: string | null } | null | undefined): string | null {
  return s?.status === "acquired" ? "Acquired" : s?.status === "majority_acquired" ? "Majority acquired" : s?.status === "closed" ? "Closed" : null;
}

function formatEmployeeValue(startup: Pick<Startup, "employee_count" | "employee_range">): string {
  if (startup.employee_count) {
    return startup.employee_range ? `${fmtEmp(startup.employee_count)} (${startup.employee_range})` : fmtEmp(startup.employee_count);
  }
  return startup.employee_range ?? "—";
}
function avatarColor(name: string): string {
  const colors = [
    "bg-violet-100 text-violet-700", "bg-blue-100 text-blue-700",
    "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-700",
    "bg-rose-100 text-rose-700", "bg-indigo-100 text-indigo-700",
    "bg-teal-100 text-teal-700", "bg-orange-100 text-orange-700",
  ];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return colors[h % colors.length];
}

const ROUND_STYLE: Record<string, string> = {
  "Pre-Seed":         "bg-purple-50 text-purple-700 border border-purple-100",
  "Seed":             "bg-blue-50 text-blue-700 border border-blue-100",
  "Series A":         "bg-emerald-50 text-emerald-700 border border-emerald-100",
  "Series B":         "bg-amber-50 text-amber-700 border border-amber-100",
  "Series C":         "bg-orange-50 text-orange-700 border border-orange-100",
  "Series D":         "bg-orange-100 text-orange-800 border border-orange-200",
  "Series E+":        "bg-red-50 text-red-700 border border-red-100",
  "Growth":           "bg-indigo-50 text-indigo-700 border border-indigo-100",
  "Bridge":           "bg-sky-50 text-sky-700 border border-sky-100",
  "Convertible Note": "bg-cyan-50 text-cyan-700 border border-cyan-100",
  "Bootstrapped":     "bg-teal-50 text-teal-700 border border-teal-100",
  "Grant":            "bg-lime-50 text-lime-700 border border-lime-100",
  "Acquired":         "bg-gray-100 text-gray-600 border border-gray-200",
  "PE Buyout":        "bg-slate-100 text-slate-700 border border-slate-200",
  "Secondary":        "bg-stone-50 text-stone-600 border border-stone-200",
  "Debt":             "bg-zinc-50 text-zinc-600 border border-zinc-200",
  "Other":            "bg-gray-50 text-gray-500 border border-gray-100",
};
const ROUND_HEX: Record<string, string> = {
  "Pre-Seed": "#7C3AED", "Seed": "#2563EB", "Series A": "#059669",
  "Series B": "#D97706", "Series C": "#EA580C", "Series D": "#C2410C",
  "Series E+": "#DC2626", "Growth": "#4338CA", "Bridge": "#0284C7",
  "Convertible Note": "#0891B2", "Bootstrapped": "#0D9488",
  "Grant": "#65A30D", "Acquired": "#6B7280",
  "PE Buyout": "#475569", "Secondary": "#78716C", "Debt": "#71717A",
  "Other": "#9CA3AF",
};

// Per-round hover glow: border highlight + ambient shadow bloom + top shimmer
const ROUND_GLOW: Record<string, { border: string; glow: string; shimmer: string }> = {
  "Pre-Seed":         { border: 'rgba(124,58,237,0.22)',  glow: 'rgba(124,58,237,0.09)',  shimmer: 'rgba(139,92,246,0.38)' },
  "Seed":             { border: 'rgba(37,99,235,0.22)',   glow: 'rgba(59,130,246,0.09)',  shimmer: 'rgba(59,130,246,0.38)' },
  "Series A":         { border: 'rgba(5,150,105,0.22)',   glow: 'rgba(16,185,129,0.09)',  shimmer: 'rgba(16,185,129,0.38)' },
  "Series B":         { border: 'rgba(217,119,6,0.22)',   glow: 'rgba(245,158,11,0.09)',  shimmer: 'rgba(245,158,11,0.38)' },
  "Series C":         { border: 'rgba(234,88,12,0.22)',   glow: 'rgba(249,115,22,0.09)',  shimmer: 'rgba(249,115,22,0.38)' },
  "Series D":         { border: 'rgba(194,65,12,0.22)',   glow: 'rgba(234,88,12,0.09)',   shimmer: 'rgba(234,88,12,0.38)' },
  "Series E+":        { border: 'rgba(220,38,38,0.22)',   glow: 'rgba(239,68,68,0.09)',   shimmer: 'rgba(239,68,68,0.38)' },
  "Growth":           { border: 'rgba(67,56,202,0.22)',   glow: 'rgba(99,102,241,0.09)',  shimmer: 'rgba(99,102,241,0.38)' },
  "Bridge":           { border: 'rgba(2,132,199,0.22)',   glow: 'rgba(14,165,233,0.09)',  shimmer: 'rgba(14,165,233,0.38)' },
  "Convertible Note": { border: 'rgba(8,145,178,0.22)',   glow: 'rgba(6,182,212,0.09)',   shimmer: 'rgba(6,182,212,0.38)' },
  "Bootstrapped":     { border: 'rgba(13,148,136,0.22)',  glow: 'rgba(20,184,166,0.09)',  shimmer: 'rgba(20,184,166,0.38)' },
  "Grant":            { border: 'rgba(101,163,13,0.22)',  glow: 'rgba(132,204,22,0.09)',  shimmer: 'rgba(132,204,22,0.38)' },
  "default":          { border: 'rgba(34,211,238,0.22)',  glow: 'rgba(34,211,238,0.09)',  shimmer: 'rgba(34,211,238,0.38)' },
};

// ── Sector Taxonomy ───────────────────────────────────────────────────────────
// SECTOR_TAXONOMY and PARENT_BY_SUB_SECTOR now live in ../../lib/taxonomy
// (shared with Onboarding.tsx's mandate step). classifyIndustry() below still
// maps any free-text industry string into that same tree.

// Longest/most-specific keywords must come first to avoid partial false matches.
const INDUSTRY_KEYWORD_MAP: Array<[string, { parent: string; sub: string }]> = [
  // AI & ML
  ["generative ai",        { parent: "AI & ML", sub: "Generative AI" }],
  ["large language model", { parent: "AI & ML", sub: "LLMs" }],
  ["computer vision",      { parent: "AI & ML", sub: "Computer Vision" }],
  ["natural language",     { parent: "AI & ML", sub: "NLP / Speech" }],
  ["speech recognition",   { parent: "AI & ML", sub: "NLP / Speech" }],
  ["ai agent",             { parent: "AI & ML", sub: "AI Agents" }],
  ["agentic",              { parent: "AI & ML", sub: "AI Agents" }],
  ["mlops",                { parent: "AI & ML", sub: "MLOps" }],
  ["ai infrastructure",    { parent: "AI & ML", sub: "AI Infrastructure" }],
  ["machine learning",     { parent: "AI & ML", sub: "AI / General" }],
  ["artificial intelligence", { parent: "AI & ML", sub: "AI / General" }],
  // Fintech
  ["insurtech",            { parent: "Fintech", sub: "Insurance / Insurtech" }],
  ["wealthtech",           { parent: "Fintech", sub: "WealthTech" }],
  ["regtech",              { parent: "Fintech", sub: "RegTech" }],
  ["neobank",              { parent: "Fintech", sub: "Banking / Neobanking" }],
  ["digital bank",         { parent: "Fintech", sub: "Banking / Neobanking" }],
  ["payment",              { parent: "Fintech", sub: "Payments" }],
  ["lending",              { parent: "Fintech", sub: "Lending" }],
  ["credit",               { parent: "Fintech", sub: "Lending" }],
  ["blockchain",           { parent: "Fintech", sub: "Crypto / Web3" }],
  ["crypto",               { parent: "Fintech", sub: "Crypto / Web3" }],
  ["defi",                 { parent: "Fintech", sub: "Crypto / Web3" }],
  ["web3",                 { parent: "Fintech", sub: "Crypto / Web3" }],
  ["compliance",           { parent: "Fintech", sub: "RegTech" }],
  ["financial technology", { parent: "Fintech", sub: "Fintech / General" }],
  ["fintech",              { parent: "Fintech", sub: "Fintech / General" }],
  // Cybersecurity
  ["zero trust",           { parent: "Cybersecurity", sub: "Zero Trust" }],
  ["cloud security",       { parent: "Cybersecurity", sub: "Cloud Security" }],
  ["data security",        { parent: "Cybersecurity", sub: "Data Security" }],
  ["identity",             { parent: "Cybersecurity", sub: "Identity & Access" }],
  ["endpoint security",    { parent: "Cybersecurity", sub: "Endpoint Security" }],
  ["threat intelligence",  { parent: "Cybersecurity", sub: "Threat Intelligence" }],
  ["cybersecurity",        { parent: "Cybersecurity", sub: "Cybersecurity / General" }],
  ["information security", { parent: "Cybersecurity", sub: "Cybersecurity / General" }],
  // SaaS & Dev Tools
  ["developer tool",       { parent: "SaaS & Dev Tools", sub: "Developer Tools" }],
  ["devops",               { parent: "SaaS & Dev Tools", sub: "DevOps / CI-CD" }],
  ["api platform",         { parent: "SaaS & Dev Tools", sub: "API Platforms" }],
  ["low-code",             { parent: "SaaS & Dev Tools", sub: "Low-Code / No-Code" }],
  ["no-code",              { parent: "SaaS & Dev Tools", sub: "Low-Code / No-Code" }],
  ["data infrastructure",  { parent: "SaaS & Dev Tools", sub: "Data Infrastructure" }],
  ["data platform",        { parent: "SaaS & Dev Tools", sub: "Data Infrastructure" }],
  ["saas",                 { parent: "SaaS & Dev Tools", sub: "SaaS / General" }],
  // E-commerce & Retail
  ["supply chain",         { parent: "E-commerce & Retail", sub: "Logistics / Supply Chain" }],
  ["logistics",            { parent: "E-commerce & Retail", sub: "Logistics / Supply Chain" }],
  ["marketplace",          { parent: "E-commerce & Retail", sub: "Marketplaces" }],
  ["retail tech",          { parent: "E-commerce & Retail", sub: "Retail Tech" }],
  ["e-commerce",           { parent: "E-commerce & Retail", sub: "E-commerce / General" }],
  ["ecommerce",            { parent: "E-commerce & Retail", sub: "E-commerce / General" }],
  ["d2c",                  { parent: "E-commerce & Retail", sub: "D2C" }],
  // Health & Life Sciences
  ["digital health",       { parent: "Health & Life Sciences", sub: "Digital Health" }],
  ["healthtech",           { parent: "Health & Life Sciences", sub: "Digital Health" }],
  ["medtech",              { parent: "Health & Life Sciences", sub: "MedTech" }],
  ["medical device",       { parent: "Health & Life Sciences", sub: "MedTech" }],
  ["genomics",             { parent: "Health & Life Sciences", sub: "Biotech / Genomics" }],
  ["biotech",              { parent: "Health & Life Sciences", sub: "Biotech / Genomics" }],
  ["life sciences",        { parent: "Health & Life Sciences", sub: "Biotech / Genomics" }],
  ["mental health",        { parent: "Health & Life Sciences", sub: "Mental Health" }],
  ["healthcare",           { parent: "Health & Life Sciences", sub: "Healthcare SaaS" }],
  // Climate & Energy
  ["cleantech",            { parent: "Climate & Energy", sub: "CleanTech" }],
  ["clean energy",         { parent: "Climate & Energy", sub: "CleanTech" }],
  ["energytech",           { parent: "Climate & Energy", sub: "EnergyTech" }],
  ["renewable",            { parent: "Climate & Energy", sub: "EnergyTech" }],
  ["carbon",               { parent: "Climate & Energy", sub: "Carbon Markets" }],
  ["sustainability",       { parent: "Climate & Energy", sub: "Sustainability" }],
  ["climate tech",         { parent: "Climate & Energy", sub: "CleanTech" }],
  // Enterprise Software
  ["business intelligence", { parent: "Enterprise Software", sub: "Analytics / BI" }],
  ["analytics",            { parent: "Enterprise Software", sub: "Analytics / BI" }],
  ["human resources",      { parent: "Enterprise Software", sub: "HR Tech" }],
  ["hr tech",              { parent: "Enterprise Software", sub: "HR Tech" }],
  ["hrtech",               { parent: "Enterprise Software", sub: "HR Tech" }],
  ["crm",                  { parent: "Enterprise Software", sub: "CRM" }],
  ["erp",                  { parent: "Enterprise Software", sub: "ERP / Finance" }],
  ["enterprise",           { parent: "Enterprise Software", sub: "Enterprise / General" }],
  // Consumer & Media
  ["social media",         { parent: "Consumer & Media", sub: "Social Media" }],
  ["gaming",               { parent: "Consumer & Media", sub: "Gaming" }],
  ["game",                 { parent: "Consumer & Media", sub: "Gaming" }],
  ["edtech",               { parent: "Consumer & Media", sub: "EdTech" }],
  ["education",            { parent: "Consumer & Media", sub: "EdTech" }],
  ["travel",               { parent: "Consumer & Media", sub: "Travel & Hospitality" }],
  ["hospitality",          { parent: "Consumer & Media", sub: "Travel & Hospitality" }],
  ["media",                { parent: "Consumer & Media", sub: "Media / Content" }],
  ["content",              { parent: "Consumer & Media", sub: "Media / Content" }],
  // DeepTech
  ["quantum",              { parent: "DeepTech", sub: "Quantum Computing" }],
  ["robotics",             { parent: "DeepTech", sub: "Robotics" }],
  ["space tech",           { parent: "DeepTech", sub: "Space Tech" }],
  ["semiconductor",        { parent: "DeepTech", sub: "Semiconductors" }],
  ["deep tech",            { parent: "DeepTech", sub: "DeepTech / General" }],
  ["deeptech",             { parent: "DeepTech", sub: "DeepTech / General" }],
];

function classifyIndustry(industry: string | null): { parent: string; sub: string } {
  if (!industry) return { parent: "Uncategorized", sub: "Uncategorized" };
  const lower = industry.toLowerCase();
  for (const [keyword, mapping] of INDUSTRY_KEYWORD_MAP) {
    if (lower.includes(keyword)) return mapping;
  }
  // Word-boundary match for very short tokens (avoids substring false-positives)
  if (/\bai\b/.test(lower))   return { parent: "AI & ML",        sub: "AI / General" };
  if (/\bml\b/.test(lower))   return { parent: "AI & ML",        sub: "AI / General" };
  if (/\bllm\b/.test(lower))  return { parent: "AI & ML",        sub: "LLMs" };
  if (/\bnlp\b/.test(lower))  return { parent: "AI & ML",        sub: "NLP / Speech" };
  if (/\bsec\b/.test(lower) || /\biam\b/.test(lower)) return { parent: "Cybersecurity", sub: "Cybersecurity / General" };
  return { parent: "Uncategorized", sub: industry };   // preserve original value as the sub label
}

// Keywords from INDUSTRY_KEYWORD_MAP that resolve to a given {parent, sub} —
// used to build a server-side ILIKE-OR filter for sub-sector drill-down
// without duplicating the keyword map itself as SQL (only the parent-level
// bucket is ported server-side, via classify_sector_parent() in the DB).
function keywordsForSub(parent: string, sub: string): string[] {
  return INDUSTRY_KEYWORD_MAP
    .filter(([, mapping]) => mapping.parent === parent && mapping.sub === sub)
    .map(([keyword]) => keyword);
}

// ── Slider step definitions ───────────────────────────────────────────────────
// STAGE_STEPS/StageStep now live in ../../lib/taxonomy (shared with
// Onboarding.tsx's mandate step, which seeds this page's stageStep directly).

const HEADCOUNT_STEPS = [
  { value: "all",      label: "All" },
  { value: "0-50",     label: "≤ 50" },
  { value: "51-100",   label: "51-100" },
  { value: "101-250",  label: "101-250" },
  { value: "251-500",  label: "251-500" },
  { value: "500+",     label: "500+" },
] as const;
type HeadcountStep = (typeof HEADCOUNT_STEPS)[number]["value"];

const TOUR_SEEN_KEY = "alphamap_tour_startups_seen";
type DensityFilter = "all" | "crowded" | "blue-ocean";

// ── Quick Questions ──────────────────────────────────────────────────────────
// Canned natural-language questions over the data we can actually answer with
// the existing filter set — each one just maps to a combination of the same
// sidebar filters a person could set by hand, so the results are exactly as
// trustworthy as the sidebar itself (no separate NL parsing/AI layer).
interface QuickQuestion {
  label: string;
  parentSector?: string;
  headcountStep?: HeadcountStep;
  stageStep?: StageStep;
  momentum?: boolean;
  density?: DensityFilter;
  fundedWithinDays?: number;
}

const QUICK_QUESTIONS: QuickQuestion[] = [
  { label: "AI companies that raised funds in the last month", parentSector: "AI & ML", fundedWithinDays: 30 },
  { label: "Companies that raised a round in the last 90 days", fundedWithinDays: 90 },
  { label: "Fast-growing companies right now",                  momentum: true },
  { label: "Fintech companies with 500+ employees",              parentSector: "Fintech", headcountStep: "500+" },
  { label: "Seed-stage companies",                                stageStep: "seed" },
  { label: "Cybersecurity startups",                              parentSector: "Cybersecurity" },
  { label: "Under-the-radar companies with little competition",   density: "blue-ocean" },
];


// ── Hierarchical Sector Filter ────────────────────────────────────────────────
// Tag/checkbox-style list for the sidebar: selecting a parent sector reveals
// its sub-sectors nested directly beneath it.

function HierarchicalSectorFilter({
  parentSector, onParentChange,
  subSector,    onSubChange,
}: {
  parentSector: string; onParentChange: (v: string) => void;
  subSector:    string; onSubChange:    (v: string) => void;
}) {
  const { t } = useTranslation();
  const parents = Object.keys(SECTOR_TAXONOMY).filter((p) => p !== "Uncategorized");

  function selectParent(p: string) {
    onParentChange(parentSector === p ? "" : p);
    onSubChange("");
  }

  const rowBase = "w-full text-left px-2.5 py-1.5 rounded-[8px] text-xs font-semibold transition-colors flex items-center justify-between";
  const rowActive = "bg-[#0F172A] text-white";
  const rowPassive = "text-gray-600 hover:bg-gray-50";

  return (
    <div className="space-y-0.5 max-h-80 overflow-y-auto pr-1">
      <button onClick={() => selectParent("")} className={`${rowBase} ${!parentSector ? rowActive : rowPassive}`}>
        {t("startups.allSectors")}
      </button>
      {parents.map((p) => {
        const subs = SECTOR_TAXONOMY[p] ?? [];
        const isActive = parentSector === p;
        return (
          <div key={p}>
            <button onClick={() => selectParent(p)} className={`${rowBase} ${isActive ? rowActive : rowPassive}`}>
              <span>{sectorLabel(p, t)}</span>
              {isActive && subs.length > 0 && <ChevronDown className="w-3 h-3 flex-none" />}
            </button>
            {isActive && subs.length > 0 && (
              <div className="ml-2.5 mt-1 mb-1.5 space-y-0.5 border-l-2 border-gray-100 pl-2.5">
                <button
                  onClick={() => onSubChange("")}
                  className={`w-full text-left px-2 py-1 rounded-[6px] text-[11px] transition-colors ${!subSector ? "text-[#0F172A] font-bold bg-gray-50" : "text-gray-500 font-medium hover:text-gray-700"}`}
                >
                  {t("startups.allOf", { sector: sectorLabel(p, t) })}
                </button>
                {subs.map((s) => (
                  <button
                    key={s}
                    onClick={() => onSubChange(subSector === s ? "" : s)}
                    className={`w-full text-left px-2 py-1 rounded-[6px] text-[11px] transition-colors ${subSector === s ? "text-[#0F172A] font-bold bg-gray-50" : "text-gray-500 font-medium hover:text-gray-700"}`}
                  >
                    {sectorLabel(s, t)}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <button onClick={() => selectParent("Uncategorized")} className={`${rowBase} ${parentSector === "Uncategorized" ? rowActive : rowPassive}`}>
        Uncategorized
      </button>
    </div>
  );
}

// ── Country Filter (sidebar) ─────────────────────────────────────────────────
// Flat searchable tag list — countries have no hierarchy, unlike sectors.

function CountryFilterList({
  countries, value, onChange,
}: {
  countries: string[]; value: string; onChange: (v: string) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const filtered = useMemo(
    () => countries.filter((c) => c.toLowerCase().includes(query.toLowerCase())),
    [countries, query],
  );
  const rowBase = "w-full text-left px-2.5 py-1.5 rounded-[8px] text-xs font-semibold transition-colors";
  const rowActive = "bg-[#0F172A] text-white";
  const rowPassive = "text-gray-600 hover:bg-gray-50";

  return (
    <div>
      <div className="relative mb-2">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-300" />
        <input
          type="text" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter countries…"
          className="w-full pl-7 pr-2 py-1.5 text-xs bg-gray-50 border border-gray-100 rounded-[8px] focus:outline-none focus:border-gray-300 focus:ring-2 focus:ring-[#0F172A]/10 transition-all"
        />
      </div>
      <div className="space-y-0.5 max-h-56 overflow-y-auto pr-1">
        <button onClick={() => onChange("")} className={`${rowBase} ${!value ? rowActive : rowPassive}`}>{t("startups.allCountries")}</button>
        {filtered.map((c) => (
          <button key={c} onClick={() => onChange(value === c ? "" : c)} className={`${rowBase} ${value === c ? rowActive : rowPassive}`}>{c}</button>
        ))}
        {filtered.length === 0 && <p className="text-[11px] text-gray-300 px-2 py-1">{t("startups.noMatches")}</p>}
      </div>
    </div>
  );
}

// ── Charts ────────────────────────────────────────────────────────────────────

interface TimelinePoint {
  year: number; date: string; roundType: string;
  amount: number; cumulative: number; color: string;
}

function buildTimelineData(rounds: FundingRound[]): TimelinePoint[] {
  const sorted = [...rounds]
    .filter((r) => r.announcement_date && r.amount_raised && r.amount_raised > 0)
    .sort((a, b) => (a.announcement_date ?? "").localeCompare(b.announcement_date ?? ""));
  let cum = 0;
  return sorted.map((r) => {
    // The cumulative line is equity raised: debt, a secondary, an acquisition or an IPO adds nothing (src/lib/capital.ts).
    if (capitalKind(r.round_type) === "equity") cum += r.amount_raised! / 1e6;
    return {
      year: new Date(r.announcement_date!).getFullYear(),
      date: r.announcement_date!,
      roundType: r.round_type ?? "Other",
      amount: r.amount_raised! / 1e6,
      cumulative: cum,
      color: ROUND_HEX[r.round_type ?? "Other"] ?? "#9CA3AF",
    };
  });
}

function TimelineTooltip({ active, payload }: {
  active?: boolean;
  payload?: Array<{ payload: TimelinePoint }>;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="bg-[#0F172A] text-white rounded-[10px] px-3 py-2.5 text-xs shadow-xl border border-white/10">
      <p className="font-bold mb-1" style={{ color: d.color }}>{d.roundType}</p>
      <p className="text-[#F59E0B]">+{fmtM(d.amount)} raised</p>
      <p className="text-gray-400">{fmtM(d.cumulative)} cumulative</p>
    </div>
  );
}

function FundingTimeline({ rounds }: { rounds: FundingRound[] }) {
  const { t } = useTranslation();
  const data = useMemo(() => buildTimelineData(rounds), [rounds]);
  if (data.length < 2) return null;

  const maxVal    = data[data.length - 1].cumulative;
  const tickFmt   = (v: number) => v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${v.toFixed(0)}M`;
  const domainMax = Math.ceil(maxVal * 1.3 / 50) * 50 || 10;

  return (
    <div className="mb-7">
      <div className="flex items-center gap-2 mb-3">
        <Clock className="w-4 h-4 text-[#F59E0B]" />
        <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("startups.fundingTimeline")}</h4>
        <span className="text-[9px] text-gray-300 ml-auto">{t("startups.cumulativeRaised")}</span>
      </div>
      <div className="bg-gray-50 rounded-[8px] p-4 border border-gray-100">
        <ResponsiveContainer width="100%" height={160}>
          <AreaChart data={data} margin={{ top: 12, right: 8, left: 4, bottom: 0 }}>
            <defs>
              <linearGradient id="fundGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor="#F59E0B" stopOpacity={0.25} />
                <stop offset="95%" stopColor="#F59E0B" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
            <XAxis dataKey="year" tick={{ fill: "#6B7280", fontSize: 10, fontWeight: 600 }} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={tickFmt} tick={{ fill: "#9CA3AF", fontSize: 10 }} axisLine={false} tickLine={false} width={56} domain={[0, domainMax]} />
            <ReTooltip content={<TimelineTooltip />} cursor={{ stroke: "#F59E0B", strokeWidth: 1, strokeDasharray: "4 2" }} />
            <Area
              type="monotone" dataKey="cumulative"
              stroke="#F59E0B" strokeWidth={2} fill="url(#fundGrad)"
              dot={(props: { cx: number; cy: number; payload: TimelinePoint }) => (
                <circle key={props.payload.date} cx={props.cx} cy={props.cy} r={5}
                  fill={props.payload.color} stroke="#F9FAFB" strokeWidth={2} />
              )}
              activeDot={{ r: 7, fill: "#F59E0B", stroke: "#F9FAFB", strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ── Growth Trend Badge ────────────────────────────────────────────────────────

function GrowthTrendBadge({ trend, light = false }: { trend: string | null | undefined; light?: boolean }) {
  if (!trend || trend === "unknown") return null;
  const cfgDark: Record<string, { Icon: React.ComponentType<{ className?: string }>; label: string; cls: string }> = {
    "rapid growth":    { Icon: TrendingUp,   label: "Rapid Growth",    cls: "bg-emerald-900/40 text-emerald-400 border-emerald-800/60" },
    "moderate growth": { Icon: TrendingUp,   label: "Moderate Growth", cls: "bg-blue-900/40 text-blue-400 border-blue-800/60" },
    "stable":          { Icon: Minus,        label: "Stable",          cls: "bg-slate-700/60 text-slate-300 border-slate-600/60" },
    "reduction":       { Icon: TrendingDown, label: "Reduction",       cls: "bg-red-900/40 text-red-400 border-red-800/60" },
  };
  const cfgLight: Record<string, { Icon: React.ComponentType<{ className?: string }>; label: string; cls: string }> = {
    "rapid growth":    { Icon: TrendingUp,   label: "Rapid Growth",    cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    "moderate growth": { Icon: TrendingUp,   label: "Moderate Growth", cls: "bg-blue-50 text-blue-700 border-blue-200" },
    "stable":          { Icon: Minus,        label: "Stable",          cls: "bg-gray-100 text-gray-600 border-gray-200" },
    "reduction":       { Icon: TrendingDown, label: "Reduction",       cls: "bg-red-50 text-red-700 border-red-200" },
  };
  const c = (light ? cfgLight : cfgDark)[trend];
  if (!c) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full border ${c.cls}`}>
      <c.Icon className="w-3 h-3" />{c.label}
    </span>
  );
}

// ── AlphaMap Score Components ─────────────────────────────────────────────────

function safeFixed(n: number | null | undefined, decimals: number, fallback = 'N/A'): string {
  return typeof n === 'number' && isFinite(n) ? n.toFixed(decimals) : fallback;
}

const TIER_CONFIG = {
  A: { ring: '#059669', bg: 'bg-emerald-50', border: 'border-emerald-200', badge: 'bg-emerald-100 text-emerald-700 border border-emerald-300', label: 'Tier A', bar: '#059669' },
  B: { ring: '#2563eb', bg: 'bg-blue-50',    border: 'border-blue-200',    badge: 'bg-blue-100 text-blue-700 border border-blue-300',       label: 'Tier B', bar: '#2563eb' },
  C: { ring: '#e11d48', bg: 'bg-rose-50',    border: 'border-rose-200',    badge: 'bg-rose-100 text-rose-700 border border-rose-300',       label: 'Tier C', bar: '#e11d48' },
} as const;

function ScoreRing({ score, tier }: { score: number | null; tier: 'A' | 'B' | 'C' }) {
  const r = 34;
  const circ = 2 * Math.PI * r;
  const safeScore = typeof score === 'number' && isFinite(score) ? score : 0;
  const offset = circ * (1 - safeScore / 100);
  const cfg = TIER_CONFIG[tier];
  return (
    <svg width="84" height="84" viewBox="0 0 84 84" className="flex-none">
      <circle cx="42" cy="42" r={r} fill="none" stroke="#E5E7EB" strokeWidth="7" />
      <circle
        cx="42" cy="42" r={r} fill="none"
        stroke={cfg.ring} strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        transform="rotate(-90 42 42)"
        style={{ transition: 'stroke-dashoffset 0.8s ease' }}
      />
      <text x="42" y="44" textAnchor="middle" dominantBaseline="middle"
        fill="#111827" fontSize="16" fontWeight="700" fontFamily="inherit">
        {safeFixed(score, 0, '—')}
      </text>
    </svg>
  );
}

// Phase 5: the personalized panel, placed above AlphaMapScorePanel in the
// Overview tab (the user's own fit leads the objective score). Same card
// shell (rounded-[8px] border p-5) and the same pending/loading treatment as
// AlphaMapScorePanel below, just in indigo instead of tier color, so the two
// read as siblings rather than two different UI languages.
//
// The "why" is deliberately limited to two facts that are already true and
// cheaply available client-side — signal_count and a plain mandate/sector
// overlap check — never a fabricated per-company similarity explanation
// ("3 things in common with X"). Same honesty bar as the Portfolio
// Velocity / Dry Powder widgets in VCModal.tsx, which this panel's hover
// disclosure copies verbatim.
function MatchScorePanel({ result, loading, mandateSectors, startup }: {
  result: MatchScoreResult | undefined;
  loading: boolean;
  mandateSectors: string[];
  startup: Startup;
}) {
  const { t } = useTranslation();

  if (loading) {
    return (
      <div className="bg-gray-50 border border-gray-100 rounded-[8px] p-4 flex items-center gap-3">
        <Sparkles className="w-4 h-4 text-gray-400 animate-pulse" />
        <span className="text-xs text-gray-400">{t("startups.matchCalculating")}</span>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="bg-gray-50 border border-gray-100 rounded-[8px] p-4 flex items-center gap-3">
        <Sparkles className="w-4 h-4 text-gray-300" />
        <span className="text-xs text-gray-400 italic">{t("startups.matchCalibrating")}</span>
      </div>
    );
  }

  const startupSectors = [startup.sector?.name, ...subSectorNames(startup)].filter((s): s is string => Boolean(s));
  const overlapSector = mandateSectors.find((sec) => startupSectors.includes(sec));

  return (
    <div className="rounded-[8px] border p-5 bg-indigo-50/40 border-indigo-100">
      <div className="flex items-center gap-2 mb-4">
        <Sparkles className="w-4 h-4 text-indigo-500" />
        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest">{t("startups.yourMatch")}</h3>
        <div className="ml-auto group relative">
          <Info className="w-3 h-3 text-gray-300 cursor-help" />
          <div className="absolute bottom-full right-0 mb-2 w-56 text-[10px] leading-relaxed text-slate-300
            invisible group-hover:visible opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-[70]"
            style={{ background: "#1a2840", border: "1px solid rgba(255,255,255,0.10)", borderRadius: 10, padding: "8px 10px", boxShadow: "0 8px 24px rgba(0,0,0,0.5)" }}>
            {t("startups.matchHint")}
            <div className="absolute top-full right-3 w-0 h-0 border-4 border-transparent" style={{ borderTopColor: "#1a2840" }} />
          </div>
        </div>
      </div>
      <div className="flex items-center gap-4">
        <div className="text-4xl font-black leading-none text-indigo-700 tabular-nums">{result.match_pct}%</div>
        <div className="flex-1 space-y-1.5">
          <p className="text-[11px] text-gray-500">
            {t("startups.matchPersonalizedTo", { count: result.signal_count })}
          </p>
          {overlapSector && (
            <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/70 text-indigo-700 border border-indigo-100">
              {t("startups.matchesFocusOn", { sector: overlapSector })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function AlphaMapScorePanel({ data, loading, err }: {
  data: AlphaScore | null; loading: boolean; err: boolean;
}) {
  const { t } = useTranslation();
  if (loading) {
    return (
      <div className="bg-gray-50 border border-gray-100 rounded-[8px] p-4 flex items-center gap-3">
        <Activity className="w-4 h-4 text-gray-400 animate-pulse" />
        <span className="text-xs text-gray-400">Calculating AlphaMap Score…</span>
      </div>
    );
  }
  if (err || !data || data.error || !data.pillars) {
    return (
      <div className="bg-gray-50 border border-gray-100 rounded-[8px] p-4 flex items-center gap-3">
        <Activity className="w-4 h-4 text-gray-300" />
        <span className="text-xs text-gray-400 italic">{t("startups.scorePending")}</span>
      </div>
    );
  }

  const cfg = TIER_CONFIG[data.tier] ?? TIER_CONFIG['C'];
  const pillars = [
    { key: 'investor_quality',  pillar: data.pillars?.investor_quality },
    { key: 'team_quality',      pillar: data.pillars?.team_quality },
    { key: 'growth_velocity',   pillar: data.pillars?.growth_velocity },
    { key: 'recency_activity',  pillar: data.pillars?.recency_activity },
    { key: 'media_coverage',    pillar: data.pillars?.media_coverage },
  ].filter((p): p is { key: string; pillar: NonNullable<typeof p.pillar> } => p.pillar != null);

  return (
    <div className={`rounded-[8px] border p-5 ${cfg.bg} ${cfg.border}`}>
      {/* Header row — wraps onto multiple lines on a narrow screen instead
          of squeezing the uppercase, letter-spaced title against the badges
          (which is what previously split "ALPHAMAP SCORE" mid-word). The
          tier badge stays pinned to the right on wider screens (sm:ml-auto)
          but flows inline with everything else on mobile, where trying to
          auto-margin it to the far right of a wrapped line looked worse
          than just letting it wrap in sequence. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 mb-4">
        <Activity className="w-4 h-4 text-gray-500 flex-none" />
        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest whitespace-nowrap">{t("startups.alphamapScore")}</h3>
        {data.archetype && (
          <span
            className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-white/70 text-gray-500 border border-black/5 whitespace-nowrap"
            title="Company maturity classification — informational only, does not change how the score is weighted."
          >
            {data.archetype === 'mature_private' ? 'Mature Private' : 'Venture-Backed'}
          </span>
        )}
        {data.safety_floor_applied && (
          <span
            className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 border border-blue-200 whitespace-nowrap"
            title="Investor Quality and Founder & Team Quality both scored 85+, so the safety floor raised this score to at least Tier B — protects strong stealth/deep-tech companies whose public visibility (growth, press) is naturally thin."
          >
            Floor applied
          </span>
        )}
        <span className={`sm:ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${cfg.badge}`}>{cfg.label}</span>
        <span className="text-[10px] text-gray-400 capitalize whitespace-nowrap">{data.confidence} confidence</span>
      </div>

      {/* Score ring + right-side breakdown */}
      <div className="flex gap-5">
        {/* Ring */}
        <div className="flex flex-col items-center gap-1">
          <ScoreRing score={data.score} tier={data.tier} />
          <span className="text-[9px] text-gray-400 uppercase tracking-wider">{t("startups.score")}</span>
        </div>

        {/* Pillar bars */}
        <div className="flex-1 flex flex-col justify-center gap-2.5">
          {pillars.map(({ pillar }) => (
            <div key={pillar.label}>
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[10px] text-gray-500">{pillar.label}</span>
                <span className="text-[10px] font-semibold text-gray-900">
                  {pillar.valid && pillar.score != null ? safeFixed(pillar.score, 0, '—') : '—'}
                  <span className="text-gray-400 font-normal"> / {pillar.weight}%</span>
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/60 overflow-hidden">
                {pillar.valid && pillar.score != null && (
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{ width: `${pillar.score}%`, backgroundColor: cfg.bar }}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Macro adjustment + sector footer */}
      <div className="mt-3 pt-3 border-t border-black/5 flex items-center justify-between text-[10px] text-gray-500">
        <span>
          Base&nbsp;
          <span className="text-gray-700 font-semibold">{safeFixed(data.base_score, 1, '—')}</span>
          &nbsp;→ macro&nbsp;
          <span className={(data.macro_adj_pct ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
            {(data.macro_adj_pct ?? 0) >= 0 ? '+' : ''}{safeFixed(data.macro_adj_pct, 1, '0')}%
          </span>
        </span>
        {data.sector_id && data.sector_id !== 'unknown' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.sector_id) && (
          <span className="text-gray-400 capitalize">{data.sector_id.replace(/-/g, ' ')}</span>
        )}
      </div>

      {/* Hover popover: detailed breakdown per pillar (kept dark — a floating
          overlay pops the same way regardless of the page underneath) */}
      <div className="mt-3 group relative">
        <button className="text-[10px] text-gray-500 hover:text-gray-700 transition-colors flex items-center gap-1">
          <Info className="w-3 h-3" /> Pillar breakdown
        </button>
        <div className="absolute bottom-6 left-0 z-50 w-72 bg-[#060f1c] border border-[#1a2a3f] rounded-lg p-4 shadow-2xl
                        opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto
                        transition-opacity duration-150">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-3">{t("startups.pillarDetails")}</p>
          {pillars.map(({ pillar }) => (
            <div key={pillar.label} className="mb-3 last:mb-0">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold text-slate-200">{pillar.label}</span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${pillar.valid ? cfg.badge : 'bg-slate-800 text-slate-500'}`}>
                  {pillar.valid && pillar.score != null ? safeFixed(pillar.score, 1, 'N/A') : 'N/A'}
                </span>
              </div>
              <div className="text-[10px] text-slate-500 space-y-0.5">
                {/* Investor Quality */}
                {pillar.detail?.best_tier != null && (
                  <div>Best investor tier <span className="text-slate-300">Tier {pillar.detail.best_tier}</span></div>
                )}
                {pillar.detail?.n_investors != null && (
                  <div>Investors on record <span className="text-slate-300">{pillar.detail.n_investors} ({pillar.detail.n_matched ?? 0} ranked)</span></div>
                )}
                {/* Founder & Team Quality */}
                {pillar.detail?.prior_exit != null && (
                  <div>Prior exit <span className="text-slate-300">{pillar.detail.prior_exit ? 'Yes +40' : 'No'}</span></div>
                )}
                {pillar.detail?.elite_background != null && (
                  <div>Elite background <span className="text-slate-300">{pillar.detail.elite_background ? 'Yes +35' : 'No'}</span></div>
                )}
                {pillar.detail?.notable_pedigree != null && (
                  <div>Notable pedigree <span className="text-slate-300">{pillar.detail.notable_pedigree ? 'Yes +25' : 'No'}</span></div>
                )}
                {pillar.detail?.n_people != null && (
                  <div>Team members checked <span className="text-slate-300">{pillar.detail.n_people}</span></div>
                )}
                {/* Growth Velocity */}
                {pillar.detail?.growth_pct != null && (
                  <div>Headcount growth <span className="text-slate-300">{pillar.detail.growth_pct.toFixed(1)}%</span></div>
                )}
                {/* Recency & Activity */}
                {pillar.detail?.days_since != null && (
                  <div>Days since last activity <span className="text-slate-300">{pillar.detail.days_since}</span></div>
                )}
                {pillar.detail?.signal != null && (
                  <div>Most recent signal <span className="text-slate-300 capitalize">{pillar.detail.signal.replace(/_/g, ' ')}</span></div>
                )}
                {/* Media Coverage & Mentions */}
                {pillar.detail?.n_recent_articles != null && (
                  <div>Articles (last {pillar.detail.window_days ?? 90}d) <span className="text-slate-300">{pillar.detail.n_recent_articles}</span></div>
                )}
                {pillar.detail?.source != null && (
                  <div>{t("startups.basis")} <span className="text-slate-300 capitalize">{pillar.detail.source.replace(/_/g, ' ')}</span></div>
                )}
              </div>
            </div>
          ))}
          <div className="mt-2 pt-2 border-t border-white/5 text-[10px] text-slate-500">
            Final = base × (1 + macro adj) — capped 1–100
          </div>
        </div>
      </div>
    </div>
  );
}

// Same pill convention as ROUND_STYLE (rounded-full, -50 bg / -700 text /
// -100 border) so this badge reads as part of the same design language as
// its neighbors, e.g. the funding-stage badge in the same card — rather
// than a visibly different, slightly heavier box.
const SCORE_BADGE_STYLE: Record<'A'|'B'|'C', string> = {
  A: 'bg-emerald-50 text-emerald-700 border border-emerald-100',
  B: 'bg-blue-50 text-blue-700 border border-blue-100',
  C: 'bg-rose-50 text-rose-700 border border-rose-100',
};

function ScoreBadge({ startupId }: { startupId: string }) {
  const [data, setData] = useState<AlphaScore | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAlphaScore(startupId)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [startupId]);

  if (loading) {
    return <div className="h-4 w-12 rounded-full bg-gray-100 animate-pulse" />;
  }
  if (!data || data.error || data.score == null || !(data.tier in SCORE_BADGE_STYLE)) return null;

  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${SCORE_BADGE_STYLE[data.tier as 'A'|'B'|'C']}`}>
      <Activity className="w-2.5 h-2.5 opacity-70" />
      {data.tier}&nbsp;{safeFixed(data.score, 0, 'N/A')}
    </span>
  );
}

// Phase 5: the personalized counterpart to ScoreBadge above. A distinct
// indigo family (never emerald/blue/rose — those already mean AlphaMap Score
// tier, and round-type badges use their own palette) keeps the two badges
// from reading as the same metric at a glance. `result` is undefined for a
// startup the caller isn't calibrated for yet — rendered as a muted
// "Calibrating" pill, same pending-state coloring as AlphaMapScorePanel's own
// gray/italic state, rather than a percentage that would misrepresent
// confidence.
function MatchBadge({ result }: { result: MatchScoreResult | undefined }) {
  const { t } = useTranslation();
  if (!result) {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap bg-gray-50 text-gray-400 border border-gray-100">
        <Sparkles className="w-2.5 h-2.5 opacity-50" />
        {t("startups.calibrating")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap bg-indigo-50 text-indigo-700 border border-indigo-100">
      <Sparkles className="w-2.5 h-2.5 opacity-70" />
      {result.match_pct}% {t("startups.match")}
    </span>
  );
}

// ── Talent & Growth Intelligence ─────────────────────────────────────────────
// NOTE: no simulated/fabricated headcount curve — if fewer than 2 real
// `headcount_history` snapshots exist for a company, the Talent & Growth tab
// renders an explicit "Data requires filling" state rather than guessing.

// Maps real ScoreHistoryPoint rows → chart-friendly shape, plus a per-point
// delta vs. the previous snapshot so the chart can flag exactly where the
// score moved up or down rather than just showing a plain trend line.
function scoreHistoryToChartPoints(
  points: ScoreHistoryPoint[],
): Array<{ label: string; score: number; delta: number }> {
  if (points.length === 0) return [];
  const first = new Date(points[0].recorded_date);
  const last  = new Date(points[points.length - 1].recorded_date);
  const spanYears = (last.getTime() - first.getTime()) / (1000 * 60 * 60 * 24 * 365);
  return points.map((p, i) => {
    const d = new Date(p.recorded_date);
    const label = spanYears >= 2
      ? String(d.getFullYear())
      : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const delta = i === 0 ? 0 : p.score - points[i - 1].score;
    return { label, score: p.score, delta };
  });
}

// Colors a score-history point green (score rose since the prior snapshot),
// red (fell), or the default ink (first point / unchanged) — this is what
// lets the chart visually flag exactly when the score moved.
function ScoreHistoryDot(props: any) {
  const { cx, cy, payload } = props;
  if (cx == null || cy == null) return null;
  const color = payload.delta > 0 ? "#059669" : payload.delta < 0 ? "#dc2626" : "#6d28d7";
  return <circle cx={cx} cy={cy} r={3.5} fill={color} stroke="#fff" strokeWidth={1.5} />;
}

// "2 months ago", "21 days ago", etc. — used by the News tab timeline.
function relativeTime(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  const then = new Date(dateStr).getTime();
  if (Number.isNaN(then)) return "";
  const diffMs = Date.now() - then;
  const days = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  if (days === 0) return "Today";
  if (days === 1) return "1 day ago";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? "1 month ago" : `${months} months ago`;
  const years = Math.floor(months / 12);
  return years === 1 ? "1 year ago" : `${years} years ago`;
}

// ── Company social links (LinkedIn / Facebook / Instagram company pages —
// distinct from a person's own profile, which is rendered via LinkedInBadge
// next to their name). Renders nothing at all when none are on file, same
// "never a placeholder" rule as the rest of the tearsheet. ─────────────────
function socialHref(url: string): string {
  return url.startsWith("http") ? url : `https://${url}`;
}

function CompanySocialRow({ startup }: { startup: Startup }) {
  const links: Array<{ key: string; url: string; icon: React.ElementType; label: string; color: string }> = [];
  if (startup.linkedin_url)  links.push({ key: "linkedin",  url: startup.linkedin_url,  icon: Linkedin,  label: "LinkedIn",  color: "#0A66C2" });
  if (startup.facebook_url)  links.push({ key: "facebook",  url: startup.facebook_url,  icon: Facebook,  label: "Facebook",  color: "#1877F2" });
  if (startup.instagram_url) links.push({ key: "instagram", url: startup.instagram_url, icon: Instagram, label: "Instagram", color: "#E1306C" });

  if (links.length === 0) return null;

  return (
    <div className="flex items-center gap-2">
      <span className="text-[9px] font-bold uppercase tracking-wider text-gray-400 mr-1">Social</span>
      {links.map(({ key, url, icon: Icon, label, color }) => (
        <a
          key={key}
          href={socialHref(url)}
          target="_blank"
          rel="noopener noreferrer"
          title={`${startup.name} on ${label}`}
          aria-label={`${startup.name} on ${label}`}
          className="flex items-center justify-center w-8 h-8 rounded-full transition-colors flex-none"
          style={{ background: `${color}1A`, color }}
          onMouseEnter={(e) => { e.currentTarget.style.background = `${color}33`; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = `${color}1A`; }}
        >
          <Icon className="w-4 h-4" />
        </a>
      ))}
    </div>
  );
}

// ── Shared tab primitives ─────────────────────────────────────────────────────

function StatCard({ icon: Icon, label, value, accent = "#F59E0B", onClick, note }: {
  icon: React.ElementType; label: string; value: string; accent?: string; onClick?: () => void;
  /** A second, quieter line under the value. */
  note?: string | null;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`rounded-[8px] p-4 flex flex-col gap-2 border bg-gray-50 border-gray-100 text-left w-full ${
        onClick ? "transition-colors hover:border-gray-300 hover:bg-white cursor-pointer" : ""
      }`}
    >
      <div className="flex items-center gap-1.5">
        <Icon className="w-3.5 h-3.5 flex-none" style={{ color: accent }} />
        <span className="text-[9px] font-bold uppercase tracking-wider text-gray-400">{label}</span>
      </div>
      <span className={`text-sm font-bold truncate ${onClick ? "text-[#0F172A] underline decoration-gray-300 underline-offset-2" : "text-gray-900"}`}>
        {value}
      </span>
      {note && <span className="text-[10px] font-medium text-gray-500 leading-snug -mt-1">{note}</span>}
    </Tag>
  );
}

// Highly visible placeholder for any dataset that is null/empty/undefined in
// the DB. Per an explicit product decision, missing data is NEVER mocked,
// guessed, or auto-filled — it's surfaced so the admin/data team can see the
// gap and go fill it.
function MissingDataState({ message }: { message: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-start gap-3 rounded-[8px] p-5 border border-dashed border-amber-400/60 bg-amber-50/60">
      <AlertCircle className="w-5 h-5 text-amber-600 flex-none mt-0.5" />
      <div>
        <p className="text-sm font-bold text-amber-800">{t("startups.dataRequiresFilling")}</p>
        <p className="text-xs text-gray-500 mt-1 leading-relaxed">{message}</p>
      </div>
    </div>
  );
}

// ── Tab 1: Overview ───────────────────────────────────────────────────────────

function CompanyHuggingFace({ startupId }: { startupId: string }) {
  const [s, setS] = useState<HfSummary | null>(null);
  useEffect(() => {
    setS(null);
    fetchHfSummary(startupId).then(setS).catch(() => setS(null));
  }, [startupId]);
  if (!s || s.models === 0) return null;
  const h = hfHeadline(s);
  return (
    <div>
      <div className="flex items-center gap-2 mb-3">
        <Activity className="w-4 h-4 text-gray-400" />
        <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">Hugging Face</h3>
      </div>
      <div className="bg-gray-50 border border-gray-100 rounded-[8px] p-4 flex flex-col gap-2 text-sm text-gray-700">
        <div>
          {s.orgs.map((o, i) => (
            <a key={o} href={hfOrgUrl(o)} target="_blank" rel="noopener noreferrer" className="text-violet-700 underline">{i > 0 ? ", " : ""}{o}</a>
          ))}
          <span className="text-gray-500"> · {h.models}{h.downloads ? ` · ${h.downloads}` : ""}{h.trend ? ` · ${h.trend}` : ""}</span>
        </div>
        {hfHasTrend(s) && (
          <div className="h-24">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={s.weekly} margin={{ top: 4, right: 0, left: -10, bottom: 0 }}>
                <XAxis dataKey="week" tick={{ fill: "#9CA3AF", fontSize: 9 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "#9CA3AF", fontSize: 9 }} axisLine={false} tickLine={false} />
                <ReTooltip />
                <Line type="monotone" dataKey="downloads" stroke="#7c3aed" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        {s.top_models.length > 0 && (
          <ul className="text-xs text-gray-600 flex flex-col gap-1">
            {s.top_models.map((m) => (
              <li key={m.name}>
                <a href={m.url} target="_blank" rel="noopener noreferrer" className="text-violet-700 underline">{m.name}</a>
                {m.downloads != null ? ` · ${m.downloads.toLocaleString("en-US")} downloads` : ""}
                {m.downloads_delta_7d != null ? ` (${m.downloads_delta_7d >= 0 ? "+" : "−"}${Math.abs(m.downloads_delta_7d).toLocaleString("en-US")} in 7 days)` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ScoreHistoryChart({ startupId }: { startupId: string }) {
  const [pts, setPts] = useState<ScoreHistoryPoint[] | null>(null);

  useEffect(() => {
    setPts(null);
    fetchScoreHistory(startupId).then(setPts).catch(() => setPts([]));
  }, [startupId]);

  const chartData = pts && pts.length >= 2 ? scoreHistoryToChartPoints(pts) : null;

  return (
    <div>
      <div className="flex items-center gap-2 mb-3">
        <Activity className="w-4 h-4 text-gray-400" />
        <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">Score Over Time</h3>
      </div>
      {chartData ? (
        <div className="bg-gray-50 border border-gray-100 rounded-[8px] p-4">
          <div className="h-32">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 4, right: 0, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: "#9CA3AF", fontSize: 9 }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fill: "#9CA3AF", fontSize: 9 }} axisLine={false} tickLine={false} />
                <ReTooltip
                  contentStyle={{ background: "#0b1626", border: "1px solid #1a2a3f", borderRadius: 8, fontSize: 11 }}
                  labelStyle={{ color: "#94a3b8" }}
                  itemStyle={{ color: "#22d3ee" }}
                  formatter={(value: number, _name, props) => {
                    const delta = props?.payload?.delta ?? 0;
                    const deltaLabel = delta > 0 ? ` (+${delta})` : delta < 0 ? ` (${delta})` : "";
                    return [`${value}${deltaLabel}`, "Score"];
                  }}
                />
                <Line type="monotone" dataKey="score" stroke="#6d28d7" strokeWidth={1.5} dot={<ScoreHistoryDot />} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center gap-3 mt-2 text-[9px] text-gray-400">
            <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-600 inline-block" />Up</span>
            <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-rose-600 inline-block" />Down</span>
          </div>
        </div>
      ) : (
        <MissingDataState message="No historical score snapshots have been recorded for this company yet — at least 2 data points are needed to plot a trend." />
      )}
    </div>
  );
}

// ── Person row (founders / leadership / team) ─────────────────────────────────
// The bio opens in a hover card (tap on touch screens) instead of being
// printed inline under every person. A person with no bio on file gets no
// popup and no "bio" hint — never an empty card.
function PersonRow({ name, subtitle, bio: rawBio, linkedinUrl, truncate = false }: {
  name: string;
  subtitle?: string | null;
  bio?: string | null;
  linkedinUrl?: string | null;
  truncate?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const bio = cleanNarrative(rawBio);
  const hasBio = !!bio && bio.trim().length > 0;
  const row = (
    <div
      className={`flex items-start gap-3 bg-gray-50 border border-gray-100 rounded-[8px] px-3.5 py-2.5 ${hasBio ? "cursor-help hover:border-amber-200 transition-colors" : ""}`}
      onClick={hasBio ? () => setOpen((o) => !o) : undefined}
    >
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-black flex-none ${avatarColor(name ?? "")}`}>
        {(name?.[0] ?? "?").toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`text-sm font-bold text-gray-900 leading-tight ${truncate ? "truncate" : ""}`}>{name}</span>
          <LinkedInBadge url={linkedinUrl ?? undefined} name={name} />
          {hasBio && <Info className="w-3 h-3 text-gray-300" aria-label="Bio available" />}
        </div>
        {subtitle && <div className={`text-[11px] text-gray-500 leading-tight mt-0.5 ${truncate ? "truncate" : ""}`}>{subtitle}</div>}
      </div>
    </div>
  );
  if (!hasBio) return row;
  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>{row}</HoverCardTrigger>
      <HoverCardContent side="top" align="start" className="z-[60] w-80 bg-[#0F172A] text-white border-white/10 text-xs leading-relaxed shadow-xl">
        <p className="font-bold text-sm">{name}</p>
        {subtitle && <p className="text-[11px] text-[#F59E0B] mt-0.5 mb-2">{subtitle}</p>}
        <p className="text-slate-300">{bio}</p>
      </HoverCardContent>
    </HoverCard>
  );
}

function OverviewTab({
  startup, alphaScore, alphaLoading, alphaErr, matchResult, matchLoading, mandateSectors,
  onFilterByMainSector, onFilterBySubSectorTag,
}: {
  startup: Startup; alphaScore: AlphaScore | null; alphaLoading: boolean; alphaErr: boolean;
  matchResult: MatchScoreResult | undefined; matchLoading: boolean; mandateSectors: string[];
  onFilterByMainSector: (parent: string) => void;
  onFilterBySubSectorTag: (tag: string) => void;
}) {
  const { t } = useTranslation();
  const hq = placeLabel(startup.city, startup.country);
  // No headquarters declared: the offices the company's site lists (owner, 2026-11-01).
  const offices = hq ? null : officesLabel(startup.offices);
  const location = hq ?? offices ?? "—";
  const origin = originNote(originFacts(startup), t);
  const sector = classifyIndustry(startup.industry);
  const sectorName = startup.sector?.name ?? sector.parent;
  // A company's stored tags (startup_sub_sectors) can be several, from any
  // parent tree — falls back to the keyword classifier's single guess only
  // when nothing has been stored yet, same precedence as sectorName above.
  const dbSubSectorTags = subSectorNames(startup);
  const subSectorTags = dbSubSectorTags.length > 0 ? dbSubSectorTags : (sector.sub ? [sector.sub] : []);

  const employeeValue = formatEmployeeValue(startup);
  const narrativeOpts = { selfName: startup.name };
  const description = cleanNarrative(startup.description, narrativeOpts);
  const valueProposition = cleanNarrative(startup.value_proposition, narrativeOpts);

  return (
    <div className="space-y-6">
      {description ? (
        <p className="text-sm text-gray-700 leading-relaxed">{description}</p>
      ) : (
        <MissingDataState message="No company description on file." />
      )}

      {valueProposition && (
        <div className="flex items-start gap-2.5 bg-cyan-50/60 border border-cyan-100 rounded-[8px] px-4 py-3">
          <Sparkles className="w-4 h-4 text-cyan-600 flex-none mt-0.5" />
          <p className="text-xs text-cyan-900 leading-relaxed font-medium">{valueProposition}</p>
        </div>
      )}

      {/* Four across when the card is wide (the window), two when it is a narrow column (the side panel). */}
      <div className="grid grid-cols-2 @2xl:grid-cols-4 gap-3">
        <StatCard icon={Calendar}  label="Founded"     value={startup.founded_year ? String(startup.founded_year) : "—"} accent="#F59E0B" />
        <StatCard icon={MapPin}    label={offices ? t("startups.offices") : origin ? t("startups.origin.headquarters") : "Location"} value={location} accent="#0e7490" note={origin} />
        <StatCard icon={Users}     label="Employees"   value={employeeValue} accent="#6d28d7" />
        <StatCard
          icon={Briefcase} label="Sector" value={sectorName} accent="#be185d"
          onClick={sectorName ? () => onFilterByMainSector(sectorName) : undefined}
        />
      </div>

      {subSectorTags.length > 0 && (
        <div>
          <div className="flex items-center gap-1.5 mb-2">
            <Layers className="w-3.5 h-3.5 flex-none text-[#7c3aed]" />
            <span className="text-[9px] font-bold uppercase tracking-wider text-gray-400">
              {subSectorTags.length > 1 ? "Sub-Sectors" : "Sub-Sector"}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {subSectorTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => onFilterBySubSectorTag(tag)}
                title={PARENT_BY_SUB_SECTOR[tag] ? `Under ${PARENT_BY_SUB_SECTOR[tag]}` : undefined}
                className="text-xs font-semibold px-2.5 py-1.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200 underline decoration-violet-300 underline-offset-2 hover:border-violet-400 hover:bg-violet-100 transition-colors"
              >
                {sectorLabel(tag, t)}
              </button>
            ))}
          </div>
        </div>
      )}

      <CompanySocialRow startup={startup} />

      <MatchScorePanel result={matchResult} loading={matchLoading} mandateSectors={mandateSectors} startup={startup} />

      <AlphaMapScorePanel data={alphaScore} loading={alphaLoading} err={alphaErr} />

      <ScoreHistoryChart startupId={startup.id} />

      <CompanyHuggingFace startupId={startup.id} />

      {startup.founders && startup.founders.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <UserRound className="w-4 h-4 text-gray-400" />
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">
              Founder{startup.founders.length > 1 ? "s" : ""}
            </h3>
          </div>
          <div className="flex flex-col gap-2">
            {startup.founders.map((f, i) => (
              <PersonRow key={i} name={f.name} subtitle={f.title} bio={f.bio} linkedinUrl={f.linkedin_url} />
            ))}
          </div>
        </div>
      )}

      {(startup.leadership ?? []).some((l) => l.group !== "board") && (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Briefcase className="w-4 h-4 text-gray-400" />
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("startups.leadership")}</h3>
          </div>
          <div className="flex flex-col gap-2">
            {(startup.leadership ?? []).filter((l) => l.group !== "board").map((l, i) => (
              <PersonRow key={i} name={l.name} subtitle={l.role} bio={l.bio} linkedinUrl={l.linkedin_url} />
            ))}
          </div>
        </div>
      )}

      {/* The board, apart from the management (owner, 2026-11-04). */}
      {(startup.leadership ?? []).some((l) => l.group === "board") && (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Briefcase className="w-4 h-4 text-gray-400" />
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">Board</h3>
          </div>
          <div className="flex flex-col gap-2">
            {(startup.leadership ?? []).filter((l) => l.group === "board").map((l, i) => (
              <PersonRow key={i} name={l.name} subtitle={l.role} bio={l.bio} linkedinUrl={l.linkedin_url} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Tab 2: Funding & Valuation ────────────────────────────────────────────────

function VerticalFundingTimeline({ rounds }: { rounds: FundingRound[] }) {
  const { t } = useTranslation();
  const newestFirst = useMemo(
    () => [...rounds].sort((a, b) => (b.announcement_date ?? "").localeCompare(a.announcement_date ?? "")),
    [rounds],
  );

  return (
    <div className="relative">
      <div className="absolute left-[13px] top-2 bottom-2 w-px bg-gray-200" />
      <div className="space-y-4">
        {newestFirst.map((r, idx) => {
          const color = ROUND_HEX[r.round_type ?? "Other"] ?? "#9CA3AF";
          return (
            <div key={r.id ?? idx} className="relative pl-9">
              <div
                className="absolute left-0 top-1 w-[27px] h-[27px] rounded-full flex items-center justify-center border-2 bg-white"
                style={{ borderColor: color }}
              >
                <div className="w-2 h-2 rounded-full" style={{ background: color }} />
              </div>
              <div className="bg-gray-50 border border-gray-100 rounded-[8px] p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${r.round_type ? (ROUND_STYLE[r.round_type] ?? ROUND_STYLE["Other"]) : "bg-gray-100 text-gray-500"}`}>
                        {roundTypeLabel(r.round_type)}
                      </span>
                      {r.announcement_date && (
                        <span className="text-xs text-gray-400">
                          {r.announcement_date_precision === "year"
                            ? r.announcement_date.slice(0, 4)
                            : new Date(r.announcement_date).toLocaleDateString("en-US", { month: "short", year: "numeric" })}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-3">
                      {r.amount_raised || r.amount_original ? (
                        <span className="text-xs text-gray-500">
                          {r.amount_currency && r.amount_original ? (
                            <span className="font-bold text-gray-900" title={t("startups.amountConvertedHint")}>
                              {formatOriginal(r.amount_original, r.amount_currency)}
                              {r.amount_raised ? <span className="font-normal text-gray-500"> (~{fmt(r.amount_raised)})</span> : null}
                            </span>
                          ) : (
                            <span className="font-bold text-gray-900">{fmt(r.amount_raised)}</span>
                          )} raised
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">{t("startups.amountNotDisclosed")}</span>
                      )}
                      {r.valuation && (
                        <span className="text-xs text-gray-500">
                          <span className="font-bold text-gray-900">{fmt(r.valuation)}</span>
                          {r.is_valuation_estimated && <span className="text-gray-400"> est.</span>} val.
                        </span>
                      )}
                    </div>
                    {r.lead_investor ? (
                      <span className="text-[10px] text-gray-400">
                        Lead: <span className="text-gray-600 font-medium">{r.lead_investor}</span>
                        {r.investors && r.investors.length > 1 && (
                          <span className="text-gray-300"> +{r.investors.length - 1} more</span>
                        )}
                      </span>
                    ) : (
                      <span className="text-[10px] text-gray-300 italic">{t("startups.investorDataRequiresFilling")}</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FundingValuationTab({ startup, sortedRounds, fundingHistoryComplete }: { startup: Startup; sortedRounds: FundingRound[]; fundingHistoryComplete?: boolean | null }) {
  const { t } = useTranslation();
  const latestRound = sortedRounds[sortedRounds.length - 1] ?? null;
  const raised = equityRaised(sortedRounds);
  const debt = debtRaised(sortedRounds);
  const arrMilestones = (startup.arr_milestones ?? []).filter((m) => m && typeof m.arr === "number");
  const valuationBenchmarks = (startup.valuation_benchmarks ?? []).filter((v) => v && typeof v.valuation === "number");
  const revenueEstimate = startup.revenue_estimate;
  const hasFinancials = arrMilestones.length > 0 || valuationBenchmarks.length > 0 ||
    (revenueEstimate && (revenueEstimate.range_low != null || revenueEstimate.range_high != null));

  return (
    <div className="space-y-6">
      {fundingHistoryComplete === false && (
        <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-[8px] px-4 py-3">
          <AlertCircle className="w-4 h-4 text-amber-600 flex-none mt-0.5" />
          <p className="text-xs text-amber-800 leading-relaxed">
            <span className="font-bold">{t("startups.fundingIncomplete")}</span> Research found signs of earlier rounds (e.g. a later-stage round with no matching Seed/Series A, or a source citing more total rounds than could be verified) that couldn't be confirmed in detail — the rounds below may not be the full story.
          </p>
        </div>
      )}
      <div className={`grid grid-cols-1 ${debt ? "sm:grid-cols-4" : "sm:grid-cols-3"} gap-3`}>
        <StatCard icon={DollarSign} label="Total Raised"     value={raised ? fmt(raised) : "—"} accent="#F59E0B" />
        {debt > 0 && <StatCard icon={DollarSign} label="Debt" value={fmt(debt)} accent="#71717A" />}
        <StatCard icon={TrendingUp} label="Latest Valuation" value={fmt(latestRound?.valuation)} accent="#0e7490" />
        <StatCard icon={Clock}      label="Last Round Type"  value={latestRound ? roundTypeLabel(latestRound.round_type) : "—"} accent="#6d28d7" />
      </div>

      {sortedRounds.length >= 2 && <FundingTimeline rounds={sortedRounds} />}

      <div>
        <div className="flex items-center gap-2 mb-3">
          <Clock className="w-4 h-4 text-gray-400" />
          <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("startups.fundingTimeline")}</h3>
        </div>
        {sortedRounds.length === 0 ? (
          <MissingDataState message="No funding rounds have been recorded for this company yet." />
        ) : (
          <VerticalFundingTimeline rounds={sortedRounds} />
        )}
      </div>

      {hasFinancials && (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <BarChart2 className="w-4 h-4 text-gray-400" />
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">Financial Milestones</h3>
          </div>
          <div className="space-y-2">
            {revenueEstimate && (revenueEstimate.range_low != null || revenueEstimate.range_high != null) && (
              <div className="flex items-center justify-between gap-3 bg-gray-50 border border-gray-100 rounded-[8px] px-4 py-3">
                <div className="min-w-0">
                  <span className="text-sm font-bold text-gray-900">
                    {revenueEstimate.range_low != null ? fmt(revenueEstimate.range_low) : "—"}
                    {" – "}
                    {revenueEstimate.range_high != null ? fmt(revenueEstimate.range_high) : "—"}
                  </span>
                  <span className="text-[10px] text-gray-400 ml-2">Est. revenue{revenueEstimate.as_of_date ? ` as of ${revenueEstimate.as_of_date.slice(0, 4)}` : ""}</span>
                </div>
                {revenueEstimate.source && <span className="text-[10px] text-gray-400 whitespace-nowrap flex-none">{revenueEstimate.source}</span>}
              </div>
            )}
            {arrMilestones.map((m, idx) => (
              <div key={`arr-${idx}`} className="flex items-center justify-between gap-3 bg-gray-50 border border-gray-100 rounded-[8px] px-4 py-3">
                <div className="min-w-0">
                  <span className="text-sm font-bold text-gray-900">{fmt(m.arr)} ARR</span>
                  {m.date && <span className="text-[10px] text-gray-400 ml-2">{m.date.slice(0, 4)}</span>}
                </div>
                {m.source && <span className="text-[10px] text-gray-400 whitespace-nowrap flex-none">{m.source}</span>}
              </div>
            ))}
            {valuationBenchmarks.map((v, idx) => (
              <div key={`val-${idx}`} className="flex items-center justify-between gap-3 bg-gray-50 border border-gray-100 rounded-[8px] px-4 py-3">
                <div className="min-w-0">
                  <span className="text-sm font-bold text-gray-900">{fmt(v.valuation)} valuation</span>
                  {v.is_estimated && <span className="text-gray-400 text-xs"> est.</span>}
                  {v.date && <span className="text-[10px] text-gray-400 ml-2">{v.date.slice(0, 4)}</span>}
                </div>
                {v.source && <span className="text-[10px] text-gray-400 whitespace-nowrap flex-none">{v.source}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Tab 3: Cap Table & Investors ──────────────────────────────────────────────

const CAP_TABLE_TIER_STYLE: Record<number, { label: string; cls: string; dot: string }> = {
  1: { label: "Tier 1 · Top-Tier",  cls: "bg-amber-50 text-amber-700 border-amber-200", dot: "#B45309" },
  2: { label: "Tier 2 · Mid-Tier",  cls: "bg-cyan-50 text-cyan-700 border-cyan-200",     dot: "#0e7490" },
  3: { label: "Tier 3 · Long-Tail", cls: "bg-gray-100 text-gray-500 border-gray-200",    dot: "#6B7280" },
};
const CAP_TABLE_UNRANKED = { label: "Unranked", cls: "bg-gray-50 text-gray-400 border-gray-200", dot: "#9CA3AF" };

interface InvestorScheduleEntry {
  name: string;
  isLead: boolean;
  roundCount: number;
  // Sum of disclosed per-round investor_amounts for this name. null means no
  // per-investor split was ever disclosed — NOT that they invested nothing.
  totalAmount: number | null;
}

// Aggregates every named investor across a company's full funding history —
// the investor schedule. Per-investor totals only include amounts explicitly
// disclosed per round (funding_rounds.investor_amounts); most rounds only
// disclose the round total, so totalAmount is commonly null even for an
// active lead investor.
function buildInvestorSchedule(rounds: FundingRound[]): InvestorScheduleEntry[] {
  const byName = new Map<string, InvestorScheduleEntry>();
  for (const r of rounds) {
    const lead = r.lead_investor?.trim();
    const names = new Set<string>();
    if (lead) names.add(lead);
    for (const inv of r.investors ?? []) {
      const name = inv?.trim();
      if (name) names.add(name);
    }
    const amountByName = new Map<string, number>();
    for (const a of r.investor_amounts ?? []) {
      if (a?.name && typeof a.amount === "number") amountByName.set(a.name.trim().toLowerCase(), a.amount);
    }
    for (const name of names) {
      const key = name.toLowerCase();
      const entry = byName.get(key) ?? { name, isLead: false, roundCount: 0, totalAmount: null };
      entry.roundCount += 1;
      if (name === lead) entry.isLead = true;
      const amt = amountByName.get(key);
      if (amt != null) entry.totalAmount = (entry.totalAmount ?? 0) + amt;
      byName.set(key, entry);
    }
  }
  return Array.from(byName.values()).sort((a, b) => {
    if (a.isLead !== b.isLead) return a.isLead ? -1 : 1;
    if (a.totalAmount != null && b.totalAmount != null) return b.totalAmount - a.totalAmount;
    if (a.totalAmount != null) return -1;
    if (b.totalAmount != null) return 1;
    return a.name.localeCompare(b.name);
  });
}

function CapTableInvestorRow({ entry, tierMap }: { entry: InvestorScheduleEntry; tierMap: Map<string, number> | null }) {
  const tier = tierMap?.get(entry.name.toLowerCase()) ?? null;
  const style = tier != null ? CAP_TABLE_TIER_STYLE[tier] : CAP_TABLE_UNRANKED;
  return (
    <div className="flex items-center justify-between gap-3 bg-gray-50 border border-gray-100 rounded-[8px] px-4 py-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className="w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-black flex-none"
          style={{ background: `${style.dot}18`, border: `1px solid ${style.dot}40`, color: style.dot }}
        >
          {entry.name[0]?.toUpperCase() ?? "?"}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold text-gray-900 truncate">{entry.name}</span>
            {entry.isLead && <Zap className="w-3 h-3 text-[#F59E0B] flex-none" />}
          </div>
          <span className="text-[10px] text-gray-400">{entry.roundCount} round{entry.roundCount === 1 ? "" : "s"}</span>
        </div>
      </div>
      <div className="flex items-center gap-2 flex-none">
        <span className="text-xs font-bold text-gray-700 whitespace-nowrap">{entry.totalAmount != null ? fmt(entry.totalAmount) : "—"}</span>
        <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap ${style.cls}`}>{style.label}</span>
      </div>
    </div>
  );
}

function CapTableTab({ startup }: { startup: Startup }) {
  const { t } = useTranslation();
  const [tierMap, setTierMap] = useState<Map<string, number> | null>(null);

  useEffect(() => {
    fetchInvestorTierMap().then(setTierMap).catch(() => setTierMap(new Map()));
  }, []);

  const schedule = useMemo(
    () => buildInvestorSchedule(startup.funding_rounds ?? []),
    [startup.funding_rounds],
  );
  const totalRaised = useMemo(
    () => equityRaised(startup.funding_rounds ?? []),
    [startup.funding_rounds],
  );

  if (schedule.length === 0) {
    return <MissingDataState message="No investors are linked to this company's funding rounds yet — the cap table has not been ingested." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between bg-gray-50 border border-gray-100 rounded-[8px] px-4 py-3.5">
        <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("startups.totalRaised")}</span>
        <span className="text-lg font-black text-gray-900">{totalRaised > 0 ? fmt(totalRaised) : "—"}</span>
      </div>
      <div>
        <div className="flex items-center gap-2 mb-3">
          <Users className="w-4 h-4 text-gray-400" />
          <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("startups.investorSchedule")}</h3>
        </div>
        <div className="space-y-2">
          {schedule.map((e) => <CapTableInvestorRow key={e.name} entry={e} tierMap={tierMap} />)}
        </div>
      </div>
      <p className="text-[10px] text-gray-400 italic flex items-center gap-1.5">
        <Info className="w-3 h-3 flex-none" />
        Per-investor amounts (⚡ = lead) are shown only when specifically disclosed in research — most rounds only report the round total, so "—" means the split wasn't public, not zero investment. Investor tier is looked up from the AlphaMap investor directory — firms not yet tracked there show as "Unranked".
      </p>
    </div>
  );
}

// ── Tab 4: Talent & Growth ─────────────────────────────────────────────────────

function TalentGrowthTab({
  startup, alphaScore, alphaLoading,
}: {
  startup: Startup; alphaScore: AlphaScore | null; alphaLoading: boolean;
}) {
  const { t } = useTranslation();
  const [realPts, setRealPts] = useState<HeadcountPoint[] | null>(null);

  useEffect(() => {
    setRealPts(null);
    fetchHeadcountHistory(startup.id).then(setRealPts).catch(() => setRealPts([]));
  }, [startup.id]);

  const series = realPts ? headcountSeries(realPts) : null;
  const growthPillar = alphaScore?.pillars?.growth_velocity ?? null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard icon={Users}    label="Employees"      value={formatEmployeeValue(startup)} accent="#0e7490" />
        <StatCard icon={Activity} label="Growth Velocity" accent="#6d28d7"
          value={growthPillar?.valid && growthPillar.score != null ? `${safeFixed(growthPillar.score, 0)} / 100` : "—"} />
        <div className="rounded-[8px] p-4 flex flex-col gap-2 border bg-gray-50 border-gray-100">
          <span className="text-[9px] font-bold uppercase tracking-wider text-gray-400">{t("startups.growthTrend")}</span>
          <GrowthTrendBadge trend={startup.growth_trend} light />
          {(!startup.growth_trend || startup.growth_trend === "unknown") && (
            <span className="text-sm font-bold text-gray-400">—</span>
          )}
        </div>
      </div>

      {!alphaLoading && growthPillar?.valid && (
        <div className="bg-gray-50 border border-gray-100 rounded-[8px] p-5">
          <div className="flex items-center gap-2 mb-3">
            <Activity className="w-4 h-4 text-[#6d28d7]" />
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">Growth Velocity</h3>
          </div>
          <div className="text-[11px] text-gray-500 space-y-1.5">
            {growthPillar.detail?.growth_pct != null && (
              <div>{t("startups.headcountGrowth")} <span className="text-gray-700 font-medium">{growthPillar.detail.growth_pct.toFixed(1)}%</span></div>
            )}
            {growthPillar.detail?.earliest_date && growthPillar.detail?.latest_date && (
              <div>Measured <span className="text-gray-700 font-medium">{growthPillar.detail.earliest_date} → {growthPillar.detail.latest_date}</span></div>
            )}
          </div>
        </div>
      )}

      <div>
        <div className="flex items-center gap-2 mb-3">
          <Users className="w-4 h-4 text-gray-400" />
          <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("startups.headcountHistory")}</h3>
        </div>
        {series && (series.official.length + series.reported.length) >= 2 ? (
          <div className="bg-gray-50 border border-gray-100 rounded-[8px] p-4">
            {series.live && (
              <div className="flex justify-end mb-2">
                <span className="text-[8px] font-semibold px-1.5 py-0.5 rounded-full border text-emerald-700 bg-emerald-50 border-emerald-200">
                  Live data
                </span>
              </div>
            )}
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis type="number" dataKey="t" domain={["dataMin", "dataMax"]} scale="time" tick={{ fill: "#9CA3AF", fontSize: 9 }} axisLine={false} tickLine={false}
                    tickFormatter={(v) => String(new Date(v).getFullYear())} />
                  <YAxis type="number" dataKey="value" tick={{ fill: "#9CA3AF", fontSize: 9 }} axisLine={false} tickLine={false} tickFormatter={(v) => fmtEmp(v)} />
                  <ReTooltip
                    cursor={{ strokeDasharray: "3 3" }}
                    content={({ active, payload }) => {
                      const p = active ? (payload?.[0]?.payload as ChartPoint | undefined) : undefined;
                      if (!p) return null;
                      return (
                        <div className="bg-[#0b1626] border border-[#1a2a3f] rounded-lg px-3 py-2 text-[11px] text-slate-200 max-w-[260px]">
                          <div className="font-semibold text-cyan-300">{pointValueText(p)} employees · {p.date}</div>
                          <div>{p.label}{p.measure ? ` · ${p.measure.replace(/_/g, " ")}` : ""}</div>
                          {p.quote && <div className="text-slate-400 mt-1 italic">“{p.quote.slice(0, 140)}”</div>}
                          {p.source && <div className="text-slate-400 mt-1 break-all">Source: {p.source}</div>}
                        </div>
                      );
                    }}
                  />
                  <ReLegend wrapperStyle={{ fontSize: 10 }} />
                  <Scatter name="Official records" data={series.official} fill="#0e7490" />
                  <Scatter name="Reported" data={series.reported} fill="#f59e0b" shape="diamond" />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[10px] text-gray-400 mt-1">Each point is a figure a source states, at its date. Nothing is estimated between points.</p>
          </div>
        ) : (
          <MissingDataState message="No historical headcount snapshots have been recorded for this company yet — at least 2 data points are needed to plot a trend." />
        )}
      </div>

      <HiringSection startupId={startup.id} />

      <div>
        <div className="flex items-center gap-2 mb-3">
          <UserRound className="w-4 h-4 text-gray-400" />
          <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">Team</h3>
        </div>
        {startup.leadership && startup.leadership.length > 0 ? (
          <div className="flex flex-col gap-2">
            {startup.leadership.filter((l) => l.group !== "board").map((l, i) => (
              <PersonRow key={i} name={l.name} subtitle={l.role} bio={l.bio} linkedinUrl={l.linkedin_url} truncate />
            ))}
          </div>
        ) : (
          <MissingDataState message="No individual team members have been identified for this company yet." />
        )}
      </div>
    </div>
  );
}

// ── Tab 5: Competitors & Market ────────────────────────────────────────────────
// Renders startup.competitors — auto-populated by scripts/bulk_enrich_all.ts
// with 4-5 direct competitors and an explanation of how each one competes.
// Any pre-existing manually-curated entries are preserved as-is by the
// pipeline's fill-null write policy. Handles both the structured object shape
// and the legacy plain-string shape (rows written before the format landed).

function CompetitorsMarketTab({ startup, onNavigate }: { startup: Startup; onNavigate: (id: string) => void }) {
  const { t } = useTranslation();
  // Competitors no verified source backs yet are shown, labelled and muted (src/lib/competitors.ts).
  const competitors = visibleCompetitors(startup.competitors);
  const companyName = startup.name;

  if (competitors.length === 0) {
    return (
      <MissingDataState message="No competitor relationships have been mapped for this company yet." />
    );
  }

  const { declared, market } = splitCompetitors(competitors);
  const card = (c: (typeof competitors)[number], idx: number) => {
        const linked = Boolean(c.startup_id);
        return (
          <div
            key={`${c.name}-${idx}`}
            title={c.source_url ? `Source: ${c.source_url}` : undefined}
            className={`flex flex-col gap-1.5 bg-gray-50 border border-gray-200 rounded-lg px-4 py-3.5 ${c.unverified ? "opacity-60 border-dashed" : ""} ${linked ? "cursor-pointer hover:border-cyan-300 hover:bg-cyan-50/40 transition-colors" : ""}`}
            onClick={linked ? () => onNavigate(c.startup_id as string) : undefined}
          >
            <div className="flex items-center gap-2">
              <CompanyLogo name={c.name} website={c.website} size={22} rounded="rounded-md" />
              <span className="text-sm font-bold text-gray-900 truncate">{c.name}</span>
              {linked && <span className="text-[10px] font-semibold text-cyan-700 bg-cyan-100 rounded-full px-2 py-0.5 flex-none">Tracked ↗</span>}
              {c.unverified && (
                <span title={t("startups.competitorUnverifiedHint")} className="text-[10px] font-semibold text-gray-500 bg-gray-200 rounded-full px-2 py-0.5 flex-none">
                  {t("startups.competitorUnverified")}
                </span>
              )}
            </div>
            {cleanNarrative(c.how_it_competes, { selfName: companyName, subjectName: c.name }) && (
              <p className="text-xs text-gray-600 leading-relaxed">{cleanNarrative(c.how_it_competes, { selfName: companyName, subjectName: c.name })}</p>
            )}
            {c.website && !linked && (
              <a
                href={c.website.startsWith("http") ? c.website : `https://${c.website}`}
                target="_blank" rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="flex items-center gap-1 text-[11px] font-medium text-gray-400 hover:text-cyan-700 transition-colors"
              >
                <Globe className="w-3 h-3 flex-none" />{c.website.replace(/^https?:\/\//, "").replace(/^www\./, "")}
              </a>
            )}
          </div>
        );
  };
  return (
    <div className="space-y-5">
      {declared.length > 0 && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{declared.map(card)}</div>}
      {market.length > 0 && (
        <div>
          <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Also in this market</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{market.map(card)}</div>
        </div>
      )}
    </div>
  );
}

// ── Tab 6: Acquisitions & IP ───────────────────────────────────────────────────
// Renders startup.acquisitions (companies THIS company bought — outbound only)
// and startup.patent_count/patent_fields/patents — nothing else. The tab is
// hidden (tabsWithData) when a company has neither acquisitions nor patents.

function AcquisitionsIPTab({ startup, onNavigate }: { startup: Startup; onNavigate: (id: string) => void }) {
  const { t } = useTranslation();
  const acquisitions = (startup.acquisitions ?? []).filter(Boolean);
  const hasPatents = (startup.patent_count ?? 0) > 0;
  const allPatents = (startup.patents ?? []).filter((p) => p && p.title);
  // More than 10: the total and the 5 latest, with "show all" (owner, 2026-11-04).
  const [showAllPatents, setShowAllPatents] = useState(false);
  const { shown: patents, total: patentTotal, collapsed: patentsCollapsed } = visiblePatents(allPatents, showAllPatents);

  if (acquisitions.length === 0 && !hasPatents && allPatents.length === 0) {
    return <MissingDataState message="No acquisitions or patents have been found for this company." />;
  }

  return (
    <div className="space-y-6">
      {hasPatents && (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Award className="w-4 h-4 text-[#6d28d7]" />
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("startups.patentPortfolio")}</h3>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-3">
            <StatCard icon={Award} label="Patents Held" value={String(startup.patent_count)} accent="#6d28d7" />
          </div>
          {startup.patent_fields && startup.patent_fields.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {startup.patent_fields.map((f) => (
                <span key={f} className="text-[10px] font-semibold px-2.5 py-1 rounded-full bg-violet-50 text-violet-700 border border-violet-200">{f}</span>
              ))}
            </div>
          )}
        </div>
      )}
      {patents.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Award className="w-4 h-4 text-gray-400" />
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">Individual Patents</h3>
            <span className="text-[10px] text-gray-400">{patentTotal > patents.length ? `${patents.length} latest of ${patentTotal}` : patentTotal}</span>
          </div>
          <div className="space-y-2">
            {patents.map((p, idx) => {
              const inner = (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-bold text-gray-900 truncate">{p.title}</span>
                    {p.filing_date && <span className="text-[10px] text-gray-400 whitespace-nowrap flex-none">{p.filing_date.slice(0, 4)}</span>}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {p.patent_number && <span className="text-[10px] font-mono text-gray-400">{p.patent_number}</span>}
                  </div>
                  {p.summary && <p className="text-xs text-gray-600 leading-relaxed">{p.summary}</p>}
                </>
              );
              return p.url ? (
                <a
                  key={`${p.title}-${idx}`} href={p.url} target="_blank" rel="noopener noreferrer"
                  className="flex flex-col gap-1.5 bg-gray-50 border border-gray-100 rounded-[8px] px-4 py-3.5 hover:border-cyan-300 hover:bg-cyan-50/40 transition-colors"
                >
                  {inner}
                </a>
              ) : (
                <div key={`${p.title}-${idx}`} className="flex flex-col gap-1.5 bg-gray-50 border border-gray-100 rounded-[8px] px-4 py-3.5">
                  {inner}
                </div>
              );
            })}
          </div>
          {patentTotal > 10 && (
            <button
              type="button" onClick={() => setShowAllPatents((v) => !v)}
              className="mt-3 text-xs font-semibold text-[#6d28d7] hover:underline"
            >
              {patentsCollapsed ? `Show all ${patentTotal} patents` : "Show the 5 latest"}
            </button>
          )}
        </div>
      )}
      {acquisitions.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Building2 className="w-4 h-4 text-gray-400" />
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest">{t("startups.acquisitions")}</h3>
          </div>
          <div className="space-y-2">
            {acquisitions.map((a, idx) => {
              const linked = Boolean(a.acquired_startup_id);
              return (
                <div
                  key={`${a.company_name}-${idx}`}
                  className={`flex flex-col gap-1.5 bg-gray-50 border border-gray-100 rounded-[8px] px-4 py-3.5 ${linked ? "cursor-pointer hover:border-cyan-300 hover:bg-cyan-50/40 transition-colors" : ""}`}
                  onClick={linked ? () => onNavigate(a.acquired_startup_id as string) : undefined}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-bold text-gray-900 truncate">{a.company_name}</span>
                      {linked && <span className="text-[10px] font-semibold text-cyan-700 bg-cyan-100 rounded-full px-2 py-0.5 flex-none">Tracked ↗</span>}
                    </div>
                    <div className="flex items-center gap-2 flex-none">
                      {a.amount != null && <span className="text-xs font-bold text-gray-700 whitespace-nowrap">{fmt(a.amount)}</span>}
                      {a.acquired_date && <span className="text-[10px] text-gray-400 whitespace-nowrap">{a.acquired_date.slice(0, 4)}</span>}
                    </div>
                  </div>
                  {a.description && <p className="text-xs text-gray-600 leading-relaxed">{a.description}</p>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Tab 7: News ─────────────────────────────────────────────────────────────
// Renders startup.news — auto-populated by scripts/bulk_enrich_all.ts,
// fill-null-when-empty (never overwrites a curated list). Sorted newest
// first; each article shows a relative-time badge computed at render time
// so it stays accurate without a re-enrichment ("2 months ago" today reads
// "3 months ago" a month from now, with no data change needed).

function NewsTab({ startup }: { startup: Startup }) {
  const items = (startup.news ?? []).filter((n) => n && n.url && n.title);

  if (items.length === 0) {
    return <MissingDataState message="No news coverage has been found for this company yet." />;
  }

  const sorted = [...items].sort((a, b) => (b.published_date ?? "").localeCompare(a.published_date ?? ""));

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {sorted.map((n, idx) => (
        <NewsCard key={`${n.url}-${idx}`} item={n} />
      ))}
    </div>
  );
}

// Rectangular card: article image on top (falls back to a neutral
// placeholder — never a stock/generic photo — when no image_url was found
// or it fails to load), then headline, summary, and a source/timeline
// footer. image_url and summary are best-effort fields from the enrichment
// pipeline — most older articles will only have title/url/source/date, so
// both sections degrade gracefully rather than leaving obvious gaps.
function NewsCard({ item: n }: { item: NewsItem }) {
  const [imgFailed, setImgFailed]     = useState(false);
  // Most articles were enriched before image_url existed, so it's usually
  // absent on what's actually in the DB — fall back to fetching the
  // article's own share-preview image on demand (see fetchArticleImage).
  const [fetchedImage, setFetchedImage] = useState<string | null>(null);

  useEffect(() => {
    if (n.image_url) return;
    let cancelled = false;
    fetchArticleImage(n.url).then((url) => { if (!cancelled) setFetchedImage(url); });
    return () => { cancelled = true; };
  }, [n.url, n.image_url]);

  const resolvedImage = n.image_url || fetchedImage;
  const showImage = !!resolvedImage && !imgFailed;

  return (
    <a
      href={n.url.startsWith("http") ? n.url : `https://${n.url}`}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex flex-col bg-white border border-gray-100 rounded-lg overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.04)] hover:border-cyan-300 hover:shadow-[0_4px_16px_rgba(15,23,42,0.08)] transition-all"
    >
      <div className="relative w-full aspect-[16/9] bg-gray-100 flex-none overflow-hidden">
        {showImage ? (
          <img
            src={resolvedImage!}
            alt=""
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100">
            <Newspaper className="w-7 h-7 text-gray-300" />
          </div>
        )}
        <ExternalLink className="absolute top-2.5 right-2.5 w-3.5 h-3.5 text-white drop-shadow opacity-0 group-hover:opacity-100 transition-opacity" />
      </div>

      <div className="flex flex-col flex-1 p-4">
        <p className="text-sm font-bold text-gray-900 leading-snug line-clamp-2">{n.title}</p>
        {n.summary && (
          <p className="text-xs text-gray-500 leading-relaxed mt-1.5 line-clamp-3">{n.summary}</p>
        )}
        <div className="flex items-center gap-2 mt-auto pt-3 flex-wrap">
          {n.source && (
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">{n.source}</span>
          )}
          {n.source && n.published_date && <span className="text-gray-300">·</span>}
          {n.published_date && (
            <span className="text-[10px] font-semibold text-cyan-700 bg-cyan-100 rounded-full px-2 py-0.5">
              {relativeTime(n.published_date)}
            </span>
          )}
        </div>
      </div>
    </a>
  );
}

// ── Tearsheet Modal ───────────────────────────────────────────────────────────

type TearsheetTab = "overview" | "funding" | "captable" | "talent" | "competitors" | "acquisitions" | "news";

const TEARSHEET_TABS: { id: TearsheetTab; label: string }[] = [
  { id: "overview",    label: "Overview" },
  { id: "funding",     label: "Funding & Valuation" },
  { id: "captable",    label: "Cap Table & Investors" },
  { id: "talent",      label: "Talent & Growth" },
  { id: "competitors", label: "Competitors & Market" },
  { id: "acquisitions", label: "Acquisitions & IP" },
  { id: "news",        label: "News" },
];

/**
 * The redesigned card folds seven tabs into five: Cap Table sits with Funding, and
 * Acquisitions & IP sits with Market. A group shows its sections one under the other.
 */
const TEARSHEET_TAB_GROUPS: { id: string; label: string; ids: TearsheetTab[] }[] = [
  { id: "overview",    label: "Overview",              ids: ["overview"] },
  { id: "funding",     label: "Funding & cap table",   ids: ["funding", "captable"] },
  { id: "talent",      label: "Team & talent",         ids: ["talent"] },
  { id: "market",      label: "Market, M&A and IP",    ids: ["competitors", "acquisitions"] },
  { id: "news",        label: "News",                  ids: ["news"] },
];

/**
 * Which tearsheet tabs have anything to show. A tab whose content would be
 * only a "Data requires filling" notice is left out of the tab bar.
 */
function tabsWithData(s: Startup): Set<TearsheetTab> {
  const rounds = s.funding_rounds ?? [];
  const has = (a: unknown[] | null | undefined) => (a ?? []).filter(Boolean).length > 0;
  const revenue = s.revenue_estimate;
  const funding = rounds.length > 0 ||
    (s.arr_milestones ?? []).some((m) => m && typeof m.arr === "number") ||
    (s.valuation_benchmarks ?? []).some((v) => v && typeof v.valuation === "number") ||
    !!(revenue && (revenue.range_low != null || revenue.range_high != null));
  const talent = s.employee_count != null || !!s.employee_range ||
    (!!s.growth_trend && s.growth_trend !== "unknown") || has(s.leadership);
  const acquisitions = has(s.acquisitions) || (s.patent_count ?? 0) > 0 ||
    (s.patents ?? []).some((p) => p && p.title);
  const tabs = new Set<TearsheetTab>(["overview"]);
  if (funding) tabs.add("funding");
  if (buildInvestorSchedule(rounds).length > 0) tabs.add("captable");
  if (talent) tabs.add("talent");
  if (visibleCompetitors(s.competitors).length > 0) tabs.add("competitors");
  if (acquisitions) tabs.add("acquisitions");
  if ((s.news ?? []).some((n) => n && n.url && n.title)) tabs.add("news");
  return tabs;
}

function TearsheetModal({
  startup, onClose, onNavigate, onFilterByMainSector, onFilterBySubSectorTag, saved, onSave, onOpenPass,
  mandateSectors, hasCrmWebhook, redesign, layout,
}: {
  startup: StartupListRow;
  /** The redesigned header and five-section layout (?ui=2). */
  redesign: boolean;
  /** "modal": a window over the page. "panel": a column beside the list, which stays usable. */
  layout: "modal" | "panel";
  onClose: () => void;
  onNavigate: (row: StartupListRow) => void;
  onFilterByMainSector: (parent: string) => void;
  onFilterBySubSectorTag: (tag: string) => void;
  saved: boolean;
  onSave: () => void;
  onOpenPass: () => void;
  mandateSectors: string[];
  hasCrmWebhook: boolean;
}) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<TearsheetTab>("overview");
  const [navLoading, setNavLoading] = useState(false);

  // This component only ever mounts while the tearsheet is open (see its
  // caller), so the hardware back button should always close it first,
  // ahead of navigating whatever page is underneath.
  useBackClose(true, onClose);

  async function handleNavigateToLinked(id: string) {
    if (navLoading) return;
    setNavLoading(true);
    try {
      const row = await fetchStartupListRowById(id);
      if (row) onNavigate(row);
    } catch (err) {
      console.error("Failed to load linked competitor:", err);
    } finally {
      setNavLoading(false);
    }
  }

  // The list only carries a lightweight summary row (no funding_rounds), so
  // the full record — including every round, needed by the Funding/Cap Table
  // tabs — is fetched on demand the moment the tearsheet opens.
  const [detail, setDetail]             = useState<Startup | null>(null);
  const [detailLoading, setDetailLoading] = useState(true);
  const [detailErr, setDetailErr]       = useState(false);

  useEffect(() => {
    setDetail(null); setDetailLoading(true); setDetailErr(false);
    fetchStartupDetail(startup.id)
      .then(setDetail)
      .catch(() => setDetailErr(true))
      .finally(() => setDetailLoading(false));
  }, [startup.id]);

  // Header facts (location, founding year, website, latest round) come from
  // the live record as soon as it loads. The list row is a snapshot of the
  // startups_search materialized view, refreshed periodically — a company
  // enriched since the last refresh would otherwise show an empty header.
  const live = detail ?? startup;

  // Tabs with nothing to show are not offered (all tabs show while loading).
  const visibleTabs = useMemo(() => {
    if (!detail) return TEARSHEET_TABS;
    const withData = tabsWithData(detail);
    return TEARSHEET_TABS.filter((tab) => withData.has(tab.id));
  }, [detail]);
  useEffect(() => {
    if (!visibleTabs.some((tab) => tab.id === activeTab)) setActiveTab("overview");
  }, [visibleTabs, activeTab]);
  // Redesigned card: a group is offered when any of its sections has data, and shows those sections together.
  const visibleGroups = useMemo(
    () => TEARSHEET_TAB_GROUPS.filter((g) => g.ids.some((id) => visibleTabs.some((tab) => tab.id === id))),
    [visibleTabs],
  );
  const activeGroup = TEARSHEET_TAB_GROUPS.find((g) => g.ids.includes(activeTab)) ?? TEARSHEET_TAB_GROUPS[0];
  const shownIds: TearsheetTab[] = redesign
    ? activeGroup.ids.filter((id) => visibleTabs.some((tab) => tab.id === id))
    : [activeTab];
  const latestLiveRound = useMemo(
    () => [...(detail?.funding_rounds ?? [])]
      .filter((r) => r.round_type)
      .sort((a, b) => (b.announcement_date ?? "").localeCompare(a.announcement_date ?? "") || (b.created_at ?? "").localeCompare(a.created_at ?? ""))[0],
    [detail],
  );
  const roundType   = (detail ? latestLiveRound?.round_type : startup.latest_round_type) ?? null;
  const roundStyle  = roundType ? (ROUND_STYLE[roundType] ?? ROUND_STYLE["Other"]) : null;
  const location    = placeLabel(live.city, live.country);
  const acq         = live as Partial<Startup>;   // exit details, when the record has them (a purchase, owner round 10)
  const origin      = originNote(originFacts(live), t);

  const sortedRounds = useMemo(
    () => [...(detail?.funding_rounds ?? [])].sort(
      (a, b) => (a.announcement_date ?? "").localeCompare(b.announcement_date ?? ""),
    ),
    [detail],
  );

  // AlphaMap Score is fetched once here and shared by Overview + Talent tabs
  // so switching tabs doesn't re-trigger the RPC call.
  const [alphaScore, setAlphaScore]     = useState<AlphaScore | null>(null);
  const [alphaLoading, setAlphaLoading] = useState(true);
  const [alphaErr, setAlphaErr]         = useState(false);

  useEffect(() => {
    setAlphaLoading(true); setAlphaErr(false); setAlphaScore(null);
    fetchAlphaScore(startup.id)
      .then(setAlphaScore)
      .catch(() => setAlphaErr(true))
      .finally(() => setAlphaLoading(false));
  }, [startup.id]);

  // Phase 5: same one-fetch-per-open pattern as AlphaMap Score above, reusing
  // the batch RPC with a single-id array — a second RPC just for the modal
  // is simpler than threading the grid's already-fetched page-level map
  // through to whichever row the user happens to click open.
  const [matchResult, setMatchResult]   = useState<MatchScoreResult | undefined>(undefined);
  const [matchLoading, setMatchLoading] = useState(true);

  useEffect(() => {
    setMatchLoading(true); setMatchResult(undefined);
    fetchMatchScores([startup.id])
      .then((map) => setMatchResult(map.get(startup.id)))
      .catch(() => {})
      .finally(() => setMatchLoading(false));
  }, [startup.id]);

  useEffect(() => { setActiveTab("overview"); }, [startup.id]);

  // Phase 6: implicit signal. Per the product spec, this deliberately does
  // NOT write per-hover/per-second events — it accumulates locally and
  // flushes exactly one "tearsheet_summary" row per company, the moment the
  // user closes the modal or navigates to a different company (a linked
  // competitor via handleNavigateToLinked counts as leaving this company's
  // view, same as closing it).
  //
  // total_active_seconds only counts time the tab was actually in the
  // foreground (document.visibilityState === "visible") — walking away with
  // the tab open in the background must not look like high engagement.
  //
  // tabsVisited lives on a ref, not state: a Set that's mutated in place by
  // the tab-tracking effect below and read back by this effect's cleanup —
  // it must never trigger a re-render on its own.
  const dwellRef = useRef<{ tabsVisited: Set<TearsheetTab> } | null>(null);

  useEffect(() => {
    const startupId = startup.id;
    const tabsVisited = new Set<TearsheetTab>(["overview"]);
    dwellRef.current = { tabsVisited };

    let activeSeconds = 0;
    let visibleSince = document.visibilityState === "visible" ? Date.now() : null;

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        visibleSince = Date.now();
      } else if (visibleSince != null) {
        activeSeconds += (Date.now() - visibleSince) / 1000;
        visibleSince = null;
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (visibleSince != null) activeSeconds += (Date.now() - visibleSince) / 1000;

      const seconds = Math.round(activeSeconds);
      // Skip the rare near-zero case (e.g. an instant misclick-close) rather
      // than writing an empty-signal row to the append-only log.
      if (seconds >= 1 || tabsVisited.size > 1) {
        logInteraction({
          startup_id: startupId,
          action_type: "tearsheet_summary",
          tabs_visited: Array.from(tabsVisited),
          total_active_seconds: seconds,
        }).catch(() => {});
      }
    };
  }, [startup.id]);

  useEffect(() => {
    for (const id of redesign ? shownIds : [activeTab]) dwellRef.current?.tabsVisited.add(id);
  }, [activeTab, redesign, shownIds.join(",")]);  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  // Phase 7: Lookalikes Drawer state. Fetched on demand when the drawer
  // opens (not preloaded with the rest of the tearsheet) since most opens of
  // a company's tearsheet never ask for its lookalikes.
  const [lookalikesOpen, setLookalikesOpen]       = useState(false);
  const [lookalikes, setLookalikes]               = useState<LookalikeResult[]>([]);
  const [lookalikesLoading, setLookalikesLoading] = useState(false);

  function handleOpenLookalikes() {
    setLookalikesOpen(true);
    setLookalikesLoading(true);
    logInteraction({ startup_id: startup.id, action_type: "lookalikes_view" }).catch(() => {});
    fetchLookalikes(startup.id)
      .then(setLookalikes)
      .catch(() => setLookalikes([]))
      .finally(() => setLookalikesLoading(false));
  }

  // Phase 8: "Generate Tear Sheet" — a client-side PDF, no server round trip,
  // so the download starts the instant it's ready (see TearsheetPdfDocument).
  const [pdfGenerating, setPdfGenerating] = useState(false);
  const [pdfDone, setPdfDone]             = useState(false);

  async function handleGenerateTearSheet() {
    if (!detail || pdfGenerating) return;
    setPdfGenerating(true);
    try {
      // Dynamically imported: @react-pdf/renderer is a large library (its own
      // layout engine, font subsetting, etc.) that most visitors never need —
      // loading it only on first click keeps it out of the main bundle
      // everyone downloads on every page load.
      const [{ pdf }, { TearsheetPdfDocument }] = await Promise.all([
        import("@react-pdf/renderer"),
        import("../components/TearsheetPdfDocument"),
      ]);
      const blob = await pdf(
        <TearsheetPdfDocument startup={detail} alphaScore={alphaScore} matchResult={matchResult} />,
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `AlphaMap-Tearsheet-${detail.name.replace(/[^a-z0-9]+/gi, "-")}-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      logInteraction({ startup_id: startup.id, action_type: "tearsheet_pdf" }).catch(() => {});
      setPdfDone(true);
      setTimeout(() => setPdfDone(false), 2000);
    } catch (err) {
      console.error("Failed to generate tear sheet:", err);
    } finally {
      setPdfGenerating(false);
    }
  }

  // Phase 9: "Sync to CRM" — the actual HMAC signing + delivery happens
  // server-side in the crm-webhook-sync Edge Function (see its header
  // comment for why); this just triggers it and reports the outcome.
  const [crmSyncing, setCrmSyncing] = useState(false);
  const [crmDone, setCrmDone]       = useState(false);
  const [crmError, setCrmError]     = useState<string | null>(null);
  const [crmPromptVisible, setCrmPromptVisible] = useState(false);

  // "Copy link": the shareable /company/<name>-<id> address (see lib/companyLink.ts).
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  async function handleCopyLink() {
    const url = `${window.location.origin}${companyPermalinkPath(startup.name, startup.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setLinkNotice(t("startups.v2.linkCopied", { defaultValue: "Link copied" }));
      setTimeout(() => setLinkNotice(null), 2500);
    } catch {
      // Clipboard blocked (older browser, embedded view): show the address so it can be copied by hand.
      setLinkNotice(url);
      setTimeout(() => setLinkNotice(null), 8000);
    }
  }

  async function handleSyncToCrm() {
    if (crmSyncing) return;
    if (!hasCrmWebhook) {
      setCrmPromptVisible(true);
      setTimeout(() => setCrmPromptVisible(false), 4000);
      return;
    }
    setCrmSyncing(true);
    setCrmError(null);
    try {
      const result = await syncStartupToCrm(startup.id);
      if (result.ok) {
        logInteraction({ startup_id: startup.id, action_type: "crm_sync" }).catch(() => {});
        setCrmDone(true);
        setTimeout(() => setCrmDone(false), 2000);
      } else {
        setCrmError(result.error ?? "Sync failed.");
        setTimeout(() => setCrmError(null), 4000);
      }
    } finally {
      setCrmSyncing(false);
    }
  }

  const asPanel = layout === "panel";
  return (
    <div
      className={asPanel ? "h-full" : "fixed inset-0 z-50 flex items-stretch sm:items-center justify-center p-0 sm:p-6"}
      style={asPanel ? undefined : { background: "rgba(6,13,25,0.55)", backdropFilter: "blur(10px)" }}
      onClick={asPanel ? undefined : onClose}
    >
      <div
        className={asPanel
          ? "relative flex flex-col h-full rounded-am-card border border-am-line bg-am-surface shadow-am-1 overflow-y-auto"
          : "relative flex flex-col w-full h-full sm:w-[90vw] sm:h-[85vh] sm:max-w-6xl sm:rounded-[10px] bg-white"}
        style={asPanel ? undefined : {
          border: "1px solid rgba(15,23,42,0.08)",
          overflow: "hidden",
          boxShadow: "0 32px 80px rgba(15,23,42,0.35), 0 0 0 1px rgba(15,23,42,0.02)",
        }}
        onClick={asPanel ? undefined : (e) => e.stopPropagation()}
      >
        {redesign ? (
          <TearsheetHeader
            startup={startup}
            website={live.website}
            location={location}
            origin={origin}
            founded={live.founded_year ?? null}
            statusBadge={acquiredBadge(acq)}
            roundLabel={roundType ? roundTypeLabel(roundType) : null}
            acquiredNote={(acq.status === "acquired" || acq.status === "majority_acquired") && acq.acquired_by
              ? `${acq.status === "majority_acquired" ? "Majority acquired by" : "Acquired by"} ${acq.acquired_by}${acq.exit_date ? ` (${acq.exit_date.slice(0, 10)})` : ""}${acq.brand_after_acquisition ? ` · now ${acq.brand_after_acquisition}` : ""}`
              : null}
            saved={saved}
            onSave={onSave}
            onClose={onClose}
            onPass={onOpenPass}
            onLookalikes={handleOpenLookalikes}
            onDownload={handleGenerateTearSheet}
            downloadState={pdfGenerating ? "busy" : pdfDone ? "done" : "idle"}
            downloadDisabled={detailLoading || !detail}
            onSyncCrm={handleSyncToCrm}
            crmState={crmSyncing ? "busy" : crmDone ? "done" : "idle"}
            onCopyLink={handleCopyLink}
            crmNotice={linkNotice ? linkNotice : crmPromptVisible
              ? <>{t("startups.crmNotConfigured")} <Link to="/profile" className="underline text-am-ink">{t("startups.crmSetUpLink")}</Link></>
              : crmError}
            match={matchResult}
            matchLoading={matchLoading}
            compact={asPanel}
            tabs={visibleGroups.map((g) => ({ id: g.id, label: g.label }))}
            activeTab={activeGroup.id}
            onTab={(id) => { const g = TEARSHEET_TAB_GROUPS.find((x) => x.id === id); if (g) setActiveTab(g.ids.find((i) => visibleTabs.some((tab) => tab.id === i)) ?? g.ids[0]); }}
          />
        ) : (
          <>
        {/* ── Fixed header (blue-gray) ──
            Three stacked rows on every width: (1) logo + name + close button,
            always reachable regardless of how many action buttons exist;
            (2) location/est/website meta, free to wrap on its own line now
            that it isn't sharing a row with the action buttons; (3) actions,
            in a wrapping row so a narrow (phone) width wraps them onto a
            second line instead of overflowing or overlapping the meta row
            above. Previously all of this — logo, name, meta, five buttons,
            the round-type badge, and the close button — sat in one single
            unwrapping flex row, which is what produced the overlapping,
            cut-off buttons on a phone-width screen. */}
        <div className="flex-none px-4 sm:px-6 pt-4 sm:pt-5 pb-4 sm:rounded-t-[10px]"
          style={{ background: "#B8C9D1", borderBottom: "1px solid rgba(15,23,42,0.10)" }}>
          <div className="flex items-start gap-3 sm:gap-4">
            <CompanyLogo name={startup.name} website={live.website} size={52} rounded="rounded-lg" />
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-lg sm:text-xl font-black text-[#0F172A] tracking-tight leading-tight sm:leading-none mb-1.5 truncate">{startup.name}</h2>
                <button
                  onClick={onClose}
                  aria-label={t("common.close")}
                  className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-[#0F172A]/50 hover:text-[#0F172A] transition-all"
                  style={{ background: "rgba(255,255,255,0)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.35)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0)")}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#0F172A]/60">
                {location && (
                  <span className="flex items-center gap-1"><MapPin className="w-3 h-3 flex-none" />{location}</span>
                )}
                {origin && (
                  <>
                    <span className="text-[#0F172A]/30">·</span>
                    <span>{origin}</span>
                  </>
                )}
                {live.founded_year && (
                  <>
                    <span className="text-[#0F172A]/30">·</span>
                    <span className="flex items-center gap-1"><Calendar className="w-3 h-3 flex-none" />Est. {live.founded_year}</span>
                  </>
                )}
                {(acq.status === "acquired" || acq.status === "majority_acquired") && acq.acquired_by && (
                  <>
                    <span className="text-[#0F172A]/30">·</span>
                    <span className="font-medium text-[#0F172A]/80">
                      {acq.status === "majority_acquired" ? "Majority acquired by" : "Acquired by"} {acq.acquired_by}
                      {acq.exit_date ? ` (${acq.exit_date.slice(0, 10)})` : ""}
                      {acq.brand_after_acquisition ? ` · now ${acq.brand_after_acquisition}` : ""}
                    </span>
                  </>
                )}
                {live.website && (
                  <>
                    <span className="text-[#0F172A]/30">·</span>
                    <a href={live.website.startsWith("http") ? live.website : `https://${live.website}`} target="_blank" rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-1 hover:text-cyan-700 transition-colors">
                      <Globe className="w-3 h-3 flex-none" />Website
                    </a>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Actions — its own wrapping row, separate from the identity row
              above, so a narrow viewport wraps buttons onto a second line
              instead of squeezing or overlapping anything. */}
          <div className="flex items-center flex-wrap gap-2 mt-3">
            {acquiredBadge(acq) ? (
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${ACQUIRED_BADGE_STYLE}`}>{acquiredBadge(acq)}</span>
            ) : roundType && roundStyle && (
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap bg-white/70`} style={{ border: "1px solid rgba(15,23,42,0.12)" }}>{roundTypeLabel(roundType)}</span>
            )}
            <button
              onClick={onSave}
              title={saved ? "Saved" : "Save"}
              aria-label={saved ? "Saved" : "Save"}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-full whitespace-nowrap bg-white/70 hover:bg-white transition-colors"
              style={{ border: "1px solid rgba(15,23,42,0.12)" }}
            >
              <Star className={`w-3.5 h-3.5 ${saved ? "fill-amber-400 text-amber-500" : "text-[#0F172A]/50"}`} />
              {saved ? "Saved" : "Save"}
            </button>
            <button
              onClick={onOpenPass}
              title="Pass"
              aria-label="Pass"
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-full whitespace-nowrap bg-white/70 hover:bg-white text-[#0F172A]/50 hover:text-rose-600 transition-colors"
              style={{ border: "1px solid rgba(15,23,42,0.12)" }}
            >
              <XCircle className="w-3.5 h-3.5" />
              Pass
            </button>
            <button
              onClick={handleOpenLookalikes}
              title="Find similar companies"
              aria-label="Find similar companies"
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-full whitespace-nowrap bg-white/70 hover:bg-white text-[#0F172A]/50 hover:text-cyan-700 transition-colors"
              style={{ border: "1px solid rgba(15,23,42,0.12)" }}
            >
              <Layers className="w-3.5 h-3.5" />
              {t("startups.lookalikes")}
            </button>
            {/* Hidden unless the profile is thin or not updated lately (company-check: deepen_status). */}
            <DeepenProfileButton startupId={startup.id} variant="chip" />
            <button
              onClick={handleGenerateTearSheet}
              disabled={pdfGenerating || detailLoading}
              title={t("startups.generateTearSheet")}
              aria-label={t("startups.generateTearSheet")}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-full whitespace-nowrap bg-white/70 hover:bg-white text-[#0F172A]/50 hover:text-amber-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ border: "1px solid rgba(15,23,42,0.12)" }}
            >
              {pdfGenerating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : pdfDone ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {pdfDone ? t("startups.downloaded") : t("startups.tearSheet")}
            </button>
            <div className="relative">
              <button
                onClick={handleSyncToCrm}
                disabled={crmSyncing}
                title={t("startups.syncToCrm")}
                aria-label={t("startups.syncToCrm")}
                className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-full whitespace-nowrap bg-white/70 hover:bg-white text-[#0F172A]/50 hover:text-emerald-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ border: "1px solid rgba(15,23,42,0.12)" }}
              >
                {crmSyncing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : crmDone ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Webhook className="w-3.5 h-3.5" />
                )}
                {crmDone ? t("startups.synced") : t("startups.syncToCrm")}
              </button>
              {(crmPromptVisible || crmError) && (
                <div
                  className="absolute top-full right-0 mt-2 w-60 text-[10px] leading-relaxed text-slate-300 z-[70]"
                  style={{ background: "#1a2840", border: "1px solid rgba(255,255,255,0.10)", borderRadius: 10, padding: "8px 10px", boxShadow: "0 8px 24px rgba(0,0,0,0.5)" }}
                >
                  {crmPromptVisible
                    ? <>{t("startups.crmNotConfigured")} <Link to="/profile" className="underline text-white">{t("startups.crmSetUpLink")}</Link></>
                    : crmError}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ── Tab bar (same blue-gray, slightly deeper) ── */}
        <div className="flex-none" style={{ background: "#AFC2CB", borderBottom: "1px solid rgba(15,23,42,0.10)" }}>
          <div className="flex items-center overflow-x-auto px-4" style={{ scrollbarWidth: "none" }}>
            {visibleTabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className="relative flex-none px-4 py-3.5 text-[11.5px] font-semibold whitespace-nowrap transition-colors"
                  style={{ color: active ? "#0F172A" : "rgba(15,23,42,0.55)" }}
                  onMouseEnter={(e) => { if (!active) e.currentTarget.style.color = "rgba(15,23,42,0.8)"; }}
                  onMouseLeave={(e) => { if (!active) e.currentTarget.style.color = "rgba(15,23,42,0.55)"; }}
                >
                  {tab.label}
                  {active && (
                    <span
                      className="absolute bottom-0 inset-x-2 h-[2px] rounded-full"
                      style={{ background: "#0F172A" }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

          </>
        )}

        {/* ── Scrollable tab content (white) ── */}
        <div
          className={`@container px-6 py-5 bg-white ${asPanel ? "flex-none" : "flex-1 overflow-y-auto"}`}
          style={{ scrollbarWidth: "thin", scrollbarColor: "rgba(15,23,42,0.15) transparent" }}
        >
          {detailLoading ? (
            <div className="flex items-center justify-center py-32"><Loader2 className="w-6 h-6 text-[#F59E0B] animate-spin" /></div>
          ) : detailErr || !detail ? (
            <div className="flex flex-col items-center py-24 gap-3 text-center">
              <AlertCircle className="w-8 h-8 text-red-400" />
              <p className="text-sm font-semibold text-[#0F172A]">{t("startups.failedToLoadCompany")}</p>
            </div>
          ) : (
            <div className="space-y-8">
              {shownIds.includes("overview") && (
                <OverviewTab
                  startup={detail} alphaScore={alphaScore} alphaLoading={alphaLoading} alphaErr={alphaErr}
                  matchResult={matchResult} matchLoading={matchLoading} mandateSectors={mandateSectors}
                  onFilterByMainSector={onFilterByMainSector} onFilterBySubSectorTag={onFilterBySubSectorTag}
                />
              )}
              {shownIds.includes("funding") && (
                <FundingValuationTab startup={detail} sortedRounds={sortedRounds} fundingHistoryComplete={detail.funding_history_complete} />
              )}
              {shownIds.includes("captable") && <CapTableTab startup={detail} />}
              {shownIds.includes("talent") && (
                <TalentGrowthTab startup={detail} alphaScore={alphaScore} alphaLoading={alphaLoading} />
              )}
              {shownIds.includes("competitors") && <CompetitorsMarketTab startup={detail} onNavigate={handleNavigateToLinked} />}
              {shownIds.includes("acquisitions") && <AcquisitionsIPTab startup={detail} onNavigate={handleNavigateToLinked} />}
              {shownIds.includes("news") && <NewsTab startup={detail} />}
            </div>
          )}
        </div>
      </div>

      {lookalikesOpen && (
        <LookalikesDrawer
          sourceName={startup.name}
          results={lookalikes}
          loading={lookalikesLoading}
          onClose={(e) => { e?.stopPropagation(); setLookalikesOpen(false); }}
          onSelect={(row) => { setLookalikesOpen(false); handleNavigateToLinked(row.id); }}
        />
      )}
    </div>
  );
}

// ── Lookalikes Drawer ────────────────────────────────────────────────────────
// Phase 7: a hand-built slide-in panel, not the unused shadcn ui/drawer.tsx
// scaffold — every other overlay in this file (TearsheetModal, CompareModal,
// PassReasonModal) is custom Tailwind, and reusing that exact backdrop
// convention (rgba(6,13,25,0.55) + blur) is what keeps this reading as the
// same product rather than a bolted-on component-library widget.
function LookalikesDrawer({
  sourceName, results, loading, onClose, onSelect,
}: {
  sourceName: string;
  results: LookalikeResult[];
  loading: boolean;
  onClose: (e?: React.MouseEvent) => void;
  onSelect: (row: LookalikeResult) => void;
}) {
  const { t } = useTranslation();

  // Nested inside TearsheetModal, so this registers its own close handler
  // after (and thus above) the tearsheet's — the hardware back button
  // closes this drawer first, leaving the tearsheet itself open underneath.
  useBackClose(true, () => onClose());

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-end"
      style={{ background: "rgba(6,13,25,0.55)", backdropFilter: "blur(10px)" }}
      onClick={onClose}
    >
      <div
        className="relative flex flex-col w-full sm:w-[420px] h-full bg-white"
        style={{
          borderLeft: "1px solid rgba(15,23,42,0.08)",
          boxShadow: "-32px 0 80px rgba(15,23,42,0.35)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex-none px-5 py-4 border-b border-gray-100 flex items-center gap-2.5">
          <Layers className="w-4 h-4 text-cyan-600 flex-none" />
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#0F172A] leading-tight">{t("startups.lookalikes")}</h3>
            <p className="text-[11px] text-gray-400 truncate">{t("startups.lookalikesSubtitle", { name: sourceName })}</p>
          </div>
          <button
            onClick={(e) => onClose(e)}
            className="ml-auto shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-[#0F172A] hover:bg-gray-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4"
          style={{ scrollbarWidth: "thin", scrollbarColor: "rgba(15,23,42,0.15) transparent" }}>
          {loading ? (
            <div className="flex items-center justify-center py-20"><Loader2 className="w-5 h-5 text-[#F59E0B] animate-spin" /></div>
          ) : results.length === 0 ? (
            <div className="flex flex-col items-center py-20 gap-3 text-center px-4">
              <Layers className="w-7 h-7 text-gray-300" />
              <p className="text-xs text-gray-400">{t("startups.noLookalikes")}</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {results.map((r) => {
                const location = placeLabel(r.city, r.country);
                return (
                  <button
                    key={r.id}
                    onClick={() => onSelect(r)}
                    className="w-full text-left flex items-start gap-3 rounded-lg border border-gray-100 bg-gray-50 hover:bg-cyan-50/40 hover:border-cyan-200 transition-colors px-3.5 py-3"
                  >
                    <CompanyLogo name={r.name} website={r.website} size={34} rounded="rounded-lg" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-gray-900 truncate">{r.name}</span>
                        <span className="ml-auto flex-none inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap bg-cyan-50 text-cyan-700 border border-cyan-100">
                          <Layers className="w-2.5 h-2.5 opacity-70" />
                          {r.similarity_pct}% {t("startups.similar")}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-gray-500 mt-0.5">
                        {r.industry && <span>{r.industry}</span>}
                        {location && <span className="flex items-center gap-1"><MapPin className="w-2.5 h-2.5" />{location}</span>}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Comparison Modal ──────────────────────────────────────────────────────────

function CompareModal({
  startups, onClose, onAddPeer,
}: {
  startups: StartupListRow[];
  onClose: () => void; onAddPeer: (s: StartupListRow) => void;
}) {
  const { t } = useTranslation();
  // Suggested peers are resolved server-side (same sector_parent + stage
  // bucket) instead of scanning the full in-memory dataset — required now
  // that only the current page of startups is ever held client-side.
  const [peers, setPeers] = useState<StartupListRow[]>([]);
  const [peersLoading, setPeersLoading] = useState(true);

  useEffect(() => {
    setPeersLoading(true);
    fetchSuggestedPeers(startups[0].id, startups.map((s) => s.id), 3)
      .then(setPeers)
      .catch(() => setPeers([]))
      .finally(() => setPeersLoading(false));
  }, [startups]);

  const chartData = startups.map((s) => ({
    name:  s.name.length > 10 ? s.name.slice(0, 9) + "…" : s.name,
    total: s.total_raised / 1e6,
    color: ROUND_HEX[s.latest_round_type ?? "Other"] ?? "#9CA3AF",
  }));

  const rows: Array<{ label: string; values: React.ReactNode[] }> = [
    { label: "Stage",       values: startups.map((s) => { const rt = s.latest_round_type; return rt ? <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${ROUND_STYLE[rt] ?? ROUND_STYLE["Other"]}`}>{rt}</span> : <span className="text-slate-600">—</span>; }) },
    { label: "Total Raised",values: startups.map((s) => <span className="font-bold text-white">{s.total_raised ? fmt(s.total_raised) : "—"}</span>) },
    { label: "Valuation",   values: startups.map((s) => <span className="font-bold text-white">{fmt(s.latest_valuation)}</span>) },
    { label: "Employees",   values: startups.map((s) => <div className="flex flex-col items-center gap-1"><span className="font-bold text-white">{fmtEmp(s.employee_count)}</span>{s.growth_trend && <GrowthTrendBadge trend={s.growth_trend} />}</div>) },
    { label: "Sector",      values: startups.map((s) => { const t = classifyIndustry(s.industry); return <div className="text-center"><div className="text-xs text-slate-300">{t.parent}</div><div className="text-[9px] text-slate-500">{t.sub !== t.parent && t.sub !== "Uncategorized" ? t.sub : ""}</div></div>; }) },
    { label: "Location",    values: startups.map((s) => <span className="text-slate-300 text-xs">{[s.city, s.country].filter(Boolean).join(", ") || "—"}</span>) },
    { label: "Founded",     values: startups.map((s) => <span className="text-slate-300">{s.founded_year ?? "—"}</span>) },
  ];

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-[#0b1626] rounded-[10px] shadow-[0_32px_80px_rgba(0,0,0,0.7)] w-full max-w-3xl max-h-[92vh] overflow-y-auto border border-[#1a2a3f]">
        <div className="sticky top-0 z-10 bg-[#060e1a] rounded-t-[10px] px-7 py-5 border-b border-[#1a2a3f] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <GitCompare className="w-5 h-5 text-[#F59E0B]" />
            <h2 className="text-base font-bold text-white">Comparing {startups.length} Companies</h2>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors">
            <X className="w-4 h-4 text-white" />
          </button>
        </div>
        <div className="p-7 space-y-8">
          {/* Company headers */}
          <div className="grid gap-3" style={{ gridTemplateColumns: `140px repeat(${startups.length}, 1fr)` }}>
            <div />
            {startups.map((s) => (
              <div key={s.id} className="flex flex-col items-center gap-2 text-center">
                <CompanyLogo name={s.name} website={s.website} size={40} rounded="rounded-lg" />
                <span className="text-sm font-bold text-white leading-tight">{s.name}</span>
              </div>
            ))}
          </div>
          {/* Metrics table */}
          <div className="bg-[#091422] border border-[#1a2a3f] rounded-[8px] overflow-hidden">
            {rows.map((row, i) => (
              <div key={row.label} className={`grid items-center gap-3 px-4 py-3.5 ${i > 0 ? "border-t border-[#1a2a3f]" : ""}`}
                style={{ gridTemplateColumns: `140px repeat(${startups.length}, 1fr)` }}>
                <span className="text-xs font-semibold text-slate-500">{row.label}</span>
                {row.values.map((v, j) => <div key={j} className="flex justify-center">{v}</div>)}
              </div>
            ))}
          </div>
          {/* Bar chart */}
          {chartData.some((d) => d.total > 0) && (
            <div>
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3">{t("startups.totalCapitalRaised")}</h3>
              <div className="bg-[#091422] border border-[#1a2a3f] rounded-[8px] p-4">
                <ResponsiveContainer width="100%" height={140}>
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 0 }} barCategoryGap="40%">
                    <CartesianGrid strokeDasharray="3 3" stroke="#1a2a3f" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: "#64748b", fontSize: 11, fontWeight: 600 }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={(v) => `$${v}M`} tick={{ fill: "#475569", fontSize: 10 }} axisLine={false} tickLine={false} width={50} />
                    <ReTooltip formatter={(v: number) => [`$${v.toFixed(0)}M total raised`, ""]}
                      contentStyle={{ background: "#0F172A", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 10, fontSize: 12 }}
                      labelStyle={{ color: "#fff", fontWeight: 700 }} itemStyle={{ color: "#F59E0B" }} cursor={{ fill: "#0d1f35" }} />
                    <Bar dataKey="total" radius={[6, 6, 0, 0]} maxBarSize={64}>
                      {chartData.map((d, i) => <Cell key={i} fill={d.color} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
          {/* Peer suggestions */}
          {peersLoading ? (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />Finding peers…
            </div>
          ) : peers.length > 0 && (
            <div>
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3">
                Suggested Peers <span className="text-slate-600 font-medium normal-case">· same sector &amp; stage</span>
              </h3>
              <div className="flex flex-wrap gap-2">
                {peers.map((peer) => (
                  <button key={peer.id} onClick={() => onAddPeer(peer)} disabled={startups.length >= 3}
                    className="flex items-center gap-2 bg-[#091422] border border-[#1a2a3f] hover:border-[#243858] disabled:opacity-40 disabled:cursor-not-allowed rounded-[8px] px-3 py-2 transition-colors">
                    <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-black flex-none ${avatarColor(peer.name)}`}>{peer.name[0]}</div>
                    <div className="text-left">
                      <div className="text-xs font-bold text-white">{peer.name}</div>
                      <div className="text-[9px] text-slate-500">{peer.industry}</div>
                    </div>
                    <Plus className="w-3 h-3 text-slate-500" />
                  </button>
                ))}
              </div>
              {startups.length >= 3 && (
                <p className="text-xs text-slate-600 mt-2">{t("startups.maxThree")}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Pass reason modal ────────────────────────────────────────────────────────
// Passing permanently excludes a company from the feed (see
// fetchPassedStartupIds/excludeStartupIds) — capturing why is a cheap,
// high-signal negative weight for the preference vector (a later phase),
// not just a confirmation dialog.

const PASS_REASONS: { value: PassReason; label: string }[] = [
  { value: "sector",    label: "Sector" },
  { value: "stage",     label: "Stage" },
  { value: "valuation", label: "Valuation" },
  { value: "team",      label: "Team" },
];

function PassReasonModal({
  startup, onClose, onConfirm, submitting,
}: {
  startup: StartupListRow;
  onClose: () => void;
  onConfirm: (reason: PassReason) => void;
  submitting: boolean;
}) {
  const [reason, setReason] = useState<PassReason | null>(null);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  // Also mounts only while open, same as TearsheetModal above — hardware
  // back closes this confirmation first rather than the tearsheet or page
  // underneath it.
  useBackClose(true, onClose);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
      style={{ background: "rgba(6,13,25,0.55)", backdropFilter: "blur(10px)" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-white rounded-[10px] border border-gray-100 p-5"
        style={{ boxShadow: "0 32px 80px rgba(15,23,42,0.35)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-bold text-[#0F172A] mb-1">Pass on {startup.name}?</h3>
        <p className="text-xs text-gray-500 mb-4">This hides it from your feed for good. What's the main reason?</p>
        <div className="grid grid-cols-2 gap-2 mb-5">
          {PASS_REASONS.map((r) => (
            <button
              key={r.value}
              type="button"
              onClick={() => setReason(r.value)}
              aria-pressed={reason === r.value}
              className={`text-sm font-semibold px-3 py-2.5 rounded-[8px] border transition-colors ${
                reason === r.value ? "bg-[#0F172A] border-[#0F172A] text-white" : "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-end gap-3">
          <button type="button" onClick={onClose} className="text-sm font-semibold text-gray-500 hover:text-[#0F172A] transition-colors">
            Cancel
          </button>
          <button
            type="button"
            disabled={!reason || submitting}
            onClick={() => reason && onConfirm(reason)}
            className="flex items-center gap-1.5 rounded-[8px] bg-[#0F172A] px-4 py-2 text-sm font-bold text-white hover:bg-gray-900 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Pass
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Grid Card ─────────────────────────────────────────────────────────────────

// The card's two stat tiles show what is actually known, in this order:
// valuation, total raised, latest round, team size, founding year — never
// an empty "—". A company with only one known fact gets one full-width
// tile; with none, the tile row is left out.
type CardTile = { key: "valuation" | "raised" | "round" | "team" | "founded"; label: string; value: string };
function cardTiles(s: StartupListRow, t: (key: string) => string): CardTile[] {
  const candidates: Array<CardTile | null> = [
    s.latest_valuation ? { key: "valuation", label: t("common.valuation"), value: fmt(s.latest_valuation) } : null,
    s.total_raised > 0 ? { key: "raised", label: t("startups.raised"), value: fmt(s.total_raised) } : null,
    s.latest_round_type
      ? { key: "round", label: "Latest round", value: s.latest_round_date ? `${s.latest_round_type} · ${s.latest_round_date.slice(0, 4)}` : s.latest_round_type }
      : null,
    s.employee_count ? { key: "team", label: "Team", value: `${fmtEmp(s.employee_count)} emp` } : null,
    s.founded_year ? { key: "founded", label: "Founded", value: String(s.founded_year) } : null,
  ];
  return candidates.filter((c): c is CardTile => c !== null).slice(0, 2);
}

// A founder chip on the grid card. Like PersonRow, the bio opens in a hover
// card (tap on touch screens) only when one is on file — never an empty popup.
function FounderChip({ name, title, bio: rawBio }: { name: string; title?: string | null; bio?: string | null }) {
  const [open, setOpen] = useState(false);
  const bio = cleanNarrative(rawBio);
  const hasBio = !!bio && bio.trim().length > 0;
  const chip = (
    <span
      className={`flex items-center gap-1 text-[10px] font-semibold text-gray-600 px-2 py-1 rounded-full bg-gray-50 border border-gray-200 ${hasBio ? "cursor-help hover:border-amber-300 transition-colors" : ""}`}
      onClick={hasBio ? (e) => { e.stopPropagation(); setOpen((o) => !o); } : undefined}
    >
      <div className="w-3.5 h-3.5 rounded-full bg-amber-100 flex items-center justify-center text-[8px] font-black text-amber-700">
        {(name?.[0] ?? "?").toUpperCase()}
      </div>
      {name.split(" ")[0]}
    </span>
  );
  if (!hasBio) return chip;
  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>{chip}</HoverCardTrigger>
      <HoverCardContent
        side="top" align="start"
        className="z-[60] w-72 bg-[#0F172A] text-white border-white/10 text-xs leading-relaxed shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="font-bold text-sm">{name}</p>
        {title && <p className="text-[11px] text-[#F59E0B] mt-0.5 mb-2">{title}</p>}
        <p className="text-slate-300">{bio}</p>
      </HoverCardContent>
    </HoverCard>
  );
}

function StartupCard({
  startup, onSelect, selected, onToggleSelect, dataTour, saved, onSave, onOpenPass, matchResult,
}: {
  startup: StartupListRow; onSelect: () => void;
  selected: boolean; onToggleSelect: (e: React.MouseEvent) => void;
  dataTour?: string;
  saved: boolean;
  onSave: (e: React.MouseEvent) => void;
  onOpenPass: (e: React.MouseEvent) => void;
  matchResult: MatchScoreResult | undefined;
}) {
  const { t } = useTranslation();
  const roundType   = startup.latest_round_type ?? null;
  const location    = placeLabel(startup.city, startup.country);
  const cardGlow    = roundType ? (ROUND_GLOW[roundType] ?? ROUND_GLOW.default) : ROUND_GLOW.default;
  const tiles       = cardTiles(startup, t);
  const cardDescription = cleanNarrative(startup.description, { selfName: startup.name });
  const tileKeys    = new Set(tiles.map((tile) => tile.key));

  return (
    <div
      data-tour={dataTour}
      onClick={onSelect}
      className="relative flex flex-col overflow-hidden cursor-pointer group rounded-[10px] border transition-all duration-300 bg-white"
      style={{
        borderColor: selected ? '#0F172A' : '#E5E7EB',
        boxShadow: selected
          ? `0 0 0 1px #0F172A, 0 4px 16px rgba(15,23,42,0.15)`
          : '0 1px 3px rgba(15,23,42,0.06), 0 1px 2px rgba(15,23,42,0.04)',
        willChange: 'transform',
      }}
      onMouseEnter={(e) => {
        if (selected) return;
        const el = e.currentTarget;
        el.style.transform = 'translateY(-3px)';
        el.style.borderColor = cardGlow.border;
        el.style.boxShadow = `0 16px 40px rgba(15,23,42,0.10), 0 0 0 1px ${cardGlow.border}`;
      }}
      onMouseLeave={(e) => {
        if (selected) return;
        const el = e.currentTarget;
        el.style.transform = '';
        el.style.borderColor = '#E5E7EB';
        el.style.boxShadow = '0 1px 3px rgba(15,23,42,0.06), 0 1px 2px rgba(15,23,42,0.04)';
      }}
    >
      {/* Top shimmer line — color keyed to funding stage */}
      <div
        className="absolute inset-x-0 top-0 h-px pointer-events-none z-10"
        style={{ background: `linear-gradient(90deg, transparent, ${cardGlow.shimmer}, transparent)` }}
      />
      {/* Save / Pass — always visible once saved (so the state reads at a
          glance), otherwise hover-revealed like the compare checkbox below. */}
      <div className={`absolute top-3 right-3 z-20 flex items-center gap-1 transition-opacity ${saved ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
        <button
          onClick={onSave}
          title={saved ? "Saved" : "Save"}
          aria-label={saved ? "Saved" : "Save"}
          className="w-7 h-7 rounded-full bg-white/90 shadow-sm border border-gray-100 flex items-center justify-center hover:border-amber-300 transition-colors"
        >
          <Star className={`w-3.5 h-3.5 ${saved ? "fill-amber-400 text-amber-500" : "text-gray-400"}`} />
        </button>
        <button
          onClick={onOpenPass}
          title="Pass"
          aria-label="Pass"
          className="w-7 h-7 rounded-full bg-white/90 shadow-sm border border-gray-100 flex items-center justify-center hover:border-rose-300 hover:text-rose-500 text-gray-400 transition-colors"
        >
          <XCircle className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="p-5 pb-4 flex-1 relative z-10">
        <div className="flex items-start gap-3 mb-3">
          <CompanyLogo name={startup.name} website={startup.website} size={40} rounded="rounded-lg" />
          <div className="flex-1 min-w-0">
            <h3 className="text-[15px] font-bold text-gray-900 truncate leading-tight">
              {startup.name}
            </h3>
            {startup.industry && (
              <span className="text-xs text-gray-500 font-medium">{startup.industry}</span>
            )}
          </div>
          {acquiredBadge(startup) ? (
            <span className={`flex-none text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${ACQUIRED_BADGE_STYLE}`}>{acquiredBadge(startup)}</span>
          ) : roundType && (
            <span className={`flex-none text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${ROUND_STYLE[roundType] ?? ROUND_STYLE["Other"]}`}>{roundTypeLabel(roundType)}</span>
          )}
        </div>
        {cardDescription && (
          <p className="text-xs text-gray-500 leading-relaxed line-clamp-2 mb-4">{cardDescription}</p>
        )}
        {tiles.length > 0 && (
          <div className="grid grid-cols-2 gap-2 mb-4">
            {tiles.map((tile) => (
              <div key={tile.key} className={`rounded-[10px] px-3 py-2 bg-gray-50 border border-gray-100 ${tiles.length === 1 ? "col-span-2" : ""}`}>
                <div className="text-[9px] font-bold text-gray-400 uppercase tracking-wider mb-0.5">{tile.label}</div>
                <div className="text-sm font-bold text-gray-900 truncate">{tile.value}</div>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-500 mb-3">
          {location    && <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{location}</span>}
          {startup.employee_count && !tileKeys.has("team") && <span className="flex items-center gap-1"><Users className="w-3 h-3" />{fmtEmp(startup.employee_count)} emp</span>}
          {startup.founded_year && !tileKeys.has("founded") && <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{startup.founded_year}</span>}
        </div>
        {startup.founders && startup.founders.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {startup.founders.slice(0, 3).map((f, i) => (
              <FounderChip key={i} name={f.name} title={f.title} bio={f.bio} />
            ))}
            {startup.founders.length > 3 && (
              <span className="text-[10px] font-semibold text-gray-400 px-2 py-1">+{startup.founders.length - 3}</span>
            )}
          </div>
        )}
      </div>
      {/* Footer — website + checkbox */}
      <div className="px-5 py-3 flex items-center justify-between gap-2 relative z-10 border-t border-gray-100">
        {startup.website ? (
          <div className="flex items-center gap-1.5 min-w-0">
            <Globe className="w-3 h-3 text-gray-400 flex-none" />
            <span className="text-[10px] text-gray-500 truncate">
              {startup.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
            </span>
          </div>
        ) : <div />}
        <MatchBadge result={matchResult} />
        <ScoreBadge startupId={startup.id} />
        <button
          onClick={onToggleSelect}
          className="flex-none p-0.5 rounded text-gray-400 hover:text-[#0F172A] transition-colors"
          aria-label={selected ? "Deselect" : "Select for comparison"}
        >
          {selected
            ? <CheckSquare className="w-4 h-4 text-[#0F172A]" />
            : <Square className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />}
        </button>
      </div>
    </div>
  );
}

// ── List Row ──────────────────────────────────────────────────────────────────

function StartupTableRow({
  startup, onSelect, selected, onToggleSelect, dataTour, saved, onSave, onOpenPass, matchResult,
}: {
  startup: StartupListRow; onSelect: () => void;
  selected: boolean; onToggleSelect: (e: React.MouseEvent) => void;
  dataTour?: string;
  saved: boolean;
  onSave: (e: React.MouseEvent) => void;
  onOpenPass: (e: React.MouseEvent) => void;
  matchResult: MatchScoreResult | undefined;
}) {
  const roundType   = startup.latest_round_type ?? null;
  const roundStyle  = roundType ? (ROUND_STYLE[roundType] ?? ROUND_STYLE["Other"]) : null;
  return (
    <tr
      data-tour={dataTour}
      onClick={onSelect}
      className="border-b border-gray-50 hover:bg-gray-50 cursor-pointer transition-colors group"
      style={selected ? { background: "rgba(15,23,42,0.03)" } : undefined}
    >
      <td className="py-3.5 pl-5 pr-1 w-8">
        <button
          onClick={onToggleSelect}
          className="flex items-center justify-center p-0.5 rounded text-gray-400 hover:text-[#0F172A] transition-colors"
          aria-label={selected ? "Deselect" : "Select for comparison"}
        >
          {selected
            ? <CheckSquare className="w-4 h-4 text-[#0F172A]" />
            : <Square className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />}
        </button>
      </td>
      <td className="py-3.5 px-4">
        <div className="flex items-center gap-3">
          <CompanyLogo name={startup.name} website={startup.website} size={32} rounded="rounded-lg" />
          <div>
            <div className="text-sm font-bold text-[#0F172A] leading-tight">{startup.name}</div>
            {startup.industry && <div className="text-[10px] text-gray-400 font-medium">{startup.industry}</div>}
          </div>
        </div>
      </td>
      <td className="py-3.5 px-4">
        {acquiredBadge(startup) ? <span className={`text-[10px] font-bold px-2 py-1 rounded-full whitespace-nowrap ${ACQUIRED_BADGE_STYLE}`}>{acquiredBadge(startup)}</span> : roundType && roundStyle ? <span className={`text-[10px] font-bold px-2 py-1 rounded-full whitespace-nowrap ${roundStyle}`}>{roundTypeLabel(roundType)}</span> : <span className="text-xs text-gray-300">—</span>}
      </td>
      <td className="py-3.5 px-4 text-xs text-gray-500">{placeLabel(startup.city, startup.country) ?? "—"}</td>
      <td className="py-3.5 px-4 text-sm font-bold text-[#0F172A]">{fmt(startup.latest_valuation)}</td>
      <td className="py-3.5 px-4 text-sm font-bold text-[#0F172A]">{fmt(startup.total_raised) || "—"}</td>
      <td className="py-3.5 px-4 text-xs text-gray-500">{fmtEmp(startup.employee_count)}</td>
      <td className="py-3.5 px-4">
        {startup.founders && startup.founders.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {startup.founders.slice(0, 2).map((f, i) => (
              <span key={i} className="text-[10px] bg-gray-50 border border-gray-100 text-gray-600 px-2 py-0.5 rounded-full font-medium">{f.name.split(" ")[0]}</span>
            ))}
            {startup.founders.length > 2 && <span className="text-[10px] text-gray-400">+{startup.founders.length - 2}</span>}
          </div>
        ) : <span className="text-xs text-gray-300">—</span>}
      </td>
      <td className="py-3.5 px-4">
        <MatchBadge result={matchResult} />
      </td>
      <td className="py-3.5 px-4">
        <div className={`flex items-center justify-end gap-1.5 transition-opacity ${saved ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
          <button
            onClick={onSave}
            title={saved ? "Saved" : "Save"}
            aria-label={saved ? "Saved" : "Save"}
            className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-amber-50 transition-colors"
          >
            <Star className={`w-3.5 h-3.5 ${saved ? "fill-amber-400 text-amber-500" : "text-gray-400"}`} />
          </button>
          <button
            onClick={onOpenPass}
            title="Pass"
            aria-label="Pass"
            className="w-7 h-7 rounded-full flex items-center justify-center text-gray-400 hover:bg-rose-50 hover:text-rose-500 transition-colors"
          >
            <XCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
}


// ── Info Tooltip ──────────────────────────────────────────────────────────────
// Hover-triggered dark popover. `align` controls the arrow / box horizontal anchor.

function InfoTooltip({
  content,
  align = "center",
}: {
  content: string;
  align?: "center" | "left" | "right";
}) {
  const boxAlign =
    align === "right" ? "right-0"
    : align === "left" ? "left-0"
    : "left-1/2 -translate-x-1/2";
  const arrowAlign =
    align === "right" ? "right-2.5"
    : align === "left" ? "left-2.5"
    : "left-1/2 -translate-x-1/2";

  return (
    <div className="relative group flex-none">
      {/* Trigger icon */}
      <div className="w-4 h-4 flex items-center justify-center rounded-full bg-[#1a2a3f] hover:bg-[#243858] cursor-help transition-colors">
        <Info className="w-2.5 h-2.5 text-slate-400 group-hover:text-slate-200 transition-colors" />
      </div>
      {/* Popover */}
      <div
        className={`absolute bottom-[calc(100%+10px)] ${boxAlign} w-60 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-50`}
      >
        <div className="bg-[#060e1a] border border-[#243858] rounded-[8px] px-3.5 py-3 text-[11px] text-slate-300 shadow-[0_12px_40px_rgba(0,0,0,0.8)] leading-relaxed">
          {content}
        </div>
        {/* Arrow */}
        <div
          className={`absolute top-full ${arrowAlign} w-2.5 h-2.5 bg-[#060e1a] border-r border-b border-[#243858] rotate-45 -mt-[5px]`}
        />
      </div>
    </div>
  );
}

// ── Pagination ────────────────────────────────────────────────────────────────

function getPageRange(current: number, total: number): Array<number | "…"> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const range: Array<number | "…"> = [1];
  if (current > 4) range.push("…");
  for (let i = Math.max(2, current - 2); i <= Math.min(total - 1, current + 2); i++) range.push(i);
  if (current < total - 3) range.push("…");
  range.push(total);
  return range;
}

function Pagination({ page, pageCount, onChange }: {
  page: number; pageCount: number; onChange: (p: number) => void;
}) {
  if (pageCount <= 1) return null;
  const pages = getPageRange(page, pageCount);
  return (
    <div className="flex items-center justify-center gap-1 mt-10 mb-2">
      <button
        onClick={() => onChange(page - 1)} disabled={page === 1}
        className="flex items-center gap-1 px-3 py-2 rounded-[10px] text-xs font-semibold text-gray-500 hover:text-[#0F172A] hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed transition-all border border-transparent hover:border-gray-200"
      >
        <ChevronLeft className="w-3.5 h-3.5" />Prev
      </button>
      <div className="flex items-center gap-1">
        {pages.map((p, i) =>
          p === "…" ? (
            <span key={`gap-${i}`} className="px-1.5 text-xs text-gray-400 select-none">…</span>
          ) : (
            <button
              key={p}
              onClick={() => onChange(p as number)}
              className={`min-w-[32px] h-8 px-2 rounded-[8px] text-xs font-semibold transition-all ${
                p === page
                  ? "bg-[#0F172A] text-white shadow-sm"
                  : "text-gray-500 hover:bg-white hover:text-[#0F172A] border border-transparent hover:border-gray-200"
              }`}
            >
              {p}
            </button>
          ),
        )}
      </div>
      <button
        onClick={() => onChange(page + 1)} disabled={page === pageCount}
        className="flex items-center gap-1 px-3 py-2 rounded-[10px] text-xs font-semibold text-gray-500 hover:text-[#0F172A] hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed transition-all border border-transparent hover:border-gray-200"
      >
        Next<ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

function headcountRange(step: HeadcountStep): { min?: number; max?: number } {
  switch (step) {
    case "0-50":    return { max: 50 };
    case "51-100":  return { min: 51,  max: 100 };
    case "101-250": return { min: 101, max: 250 };
    case "251-500": return { min: 251, max: 500 };
    case "500+":    return { min: 501 };
    default:        return {};
  }
}

export function Startups() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  // ── Server-side rows for the CURRENT page only — never the full dataset ──
  const [rows, setRows]                 = useState<StartupListRow[]>([]);
  const [rowsLoading, setRowsLoading]   = useState(true);
  const [loadError, setLoadError]       = useState<string | null>(null);
  const [totalCount, setTotalCount]     = useState(0);
  const [countries, setCountries]       = useState<string[]>([]);
  const [refreshKey, setRefreshKey]     = useState(0);
  const [exporting, setExporting]       = useState(false);
  const [exportError, setExportError]   = useState<string | null>(null);

  const [search, setSearch]             = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  // "Check a company" for a name the search did not find (stage 5 of that feature).
  const [checkName, setCheckName] = useState<string | null>(null);
  const [parentSector, setParentSector] = useState("");
  const [subSector, setSubSector]       = useState("");
  // Set exclusively by clicking a sub-sector tag chip on a company's own
  // tearsheet (see handleFilterBySubSectorTag) — a distinct axis from
  // parentSector/subSector above: it matches the exact stored tag
  // (sub_sector_names) regardless of the matching companies' own main
  // sector, whereas parentSector/subSector browse the taxonomy hierarchy
  // via the existing keyword-based drill-down. Mutually exclusive with that
  // pair so the two never silently AND together into an empty result.
  const [subSectorTag, setSubSectorTag] = useState("");
  const [countryFilter, setCountry]     = useState("");
  // HQ, founding country or R&D centre in Israel (startups_market.israel_related).
  const [israelRelated, setIsraelRelated] = useState(false);
  // Stage is multi-select. `stageStep` / `setStageStep` stay as the single-bucket view of the same
  // state, so the older sidebar, quick questions and onboarding seeding keep working unchanged.
  const [stageSteps, setStageSteps]     = useState<StageChoice[]>([]);
  const stageStep: StageStep = stageSteps.length === 1 ? stageSteps[0] : "all";
  const setStageStep = (v: StageStep) => setStageSteps(v === "all" ? [] : [v as StageChoice]);
  const [headcountStep, setHeadcount]   = useState<HeadcountStep>("all");
  const [momentumFilter, setMomentum]   = useState(false);
  const [densityFilter, setDensity]     = useState<DensityFilter>("all");
  const [fundedWithinDays, setFundedWithinDays] = useState<number | null>(null);
  // Redesigned page (FilterBar + table), off unless ?ui=2 — see lib/uiFlag.ts.
  const [uiV2] = useState(() => resolveUiV2(searchParams.get("ui")));
  const isMobile = useIsMobile(); // the table needs width; phones keep the card layout
  const [viewMode, setViewState] = useState<"grid" | "list">(() => {
    if (!uiV2) return "grid";
    try { return localStorage.getItem("am_startups_view") === "grid" ? "grid" : "list"; } catch { return "list"; }
  });
  const setView = (v: "grid" | "list") => {
    setViewState(v);
    if (uiV2) { try { localStorage.setItem("am_startups_view", v); } catch { /* storage blocked */ } }
  };
  const [valuationRange, setValuationRange] = useState<MoneyRange>(EMPTY_RANGE);
  const [raisedRange, setRaisedRange]       = useState<MoneyRange>(EMPTY_RANGE);
  const [updatedWithinDays, setUpdatedWithinDays] = useState<number | null>(null);
  const [sort, setSort]                 = useState<StartupSort | null>(null);
  const [density, setTableDensity]      = useState<"comfortable" | "compact">("comfortable");
  const [drawerOpen, setDrawerOpen]     = useState(false);
  const [tearsheetStartup, setSelected] = useState<StartupListRow | null>(null);
  // Map (not Set) so a selection made on one page survives navigating to
  // another page — Compare needs the full row object, not just an id, since
  // `rows` only ever holds the current page's 40 records.
  const [selected, setSelectedMap]      = useState<Map<string, StartupListRow>>(new Map());
  const [showCompare, setShowCompare]   = useState(false);
  const [page, setPage]                 = useState(1);
  const navigate = useNavigate();
  const watchlist = useWatchlistMembership();
  const [watchlistBusy, setWatchlistBusy] = useState(false);
  const [watchlistError, setWatchlistError] = useState<string | null>(null);

  // Every startup the user has ever passed on — permanently excluded from
  // every future query (see the filters useMemo below), not just hidden from
  // the current `rows` array.
  const [passedIds, setPassedIds] = useState<Set<string>>(new Set());
  const [passReasonTarget, setPassReasonTarget] = useState<StartupListRow | null>(null);
  const [passSubmitting, setPassSubmitting] = useState(false);

  // Phase 5: personalized match scores for whatever page of `rows` is
  // currently on screen, fetched in one batch RPC call rather than per card
  // (see fetchMatchScores). Absent from the map = still calibrating.
  const [matchScores, setMatchScores] = useState<Map<string, MatchScoreResult>>(new Map());
  // The user's onboarding sector picks, kept around (beyond the one-time
  // filter-seeding effect below) so the tearsheet's Match panel can flag a
  // sector overlap without a second fetch.
  const [mandateSectors, setMandateSectors] = useState<string[]>([]);
  // Phase 9: whether the user has a CRM webhook configured at all, fetched
  // once here (not per tearsheet open) so the "Sync to CRM" button knows
  // whether to prompt "set one up first" without an extra round trip every
  // time a company is opened.
  const [hasCrmWebhook, setHasCrmWebhook] = useState(false);

  // First-time visitors get the walkthrough automatically, once; anyone else
  // can replay it from the "?" button in the title bar.
  const [tourOpen, setTourOpen] = useState(false);
  useEffect(() => {
    if (!uiV2 && !localStorage.getItem(TOUR_SEEN_KEY)) setTourOpen(true);
  }, [uiV2]);
  function closeTour() {
    localStorage.setItem(TOUR_SEEN_KEY, "1");
    setTourOpen(false);
  }
  const tourSteps: TourStep[] = [
    { target: '[data-tour="search-input"]',    icon: Search,           title: t("tour.steps.search.title"),    description: t("tour.steps.search.body") },
    { target: '[data-tour="filter-sectors"]',  icon: Building2,        title: t("tour.steps.sectors.title"),   description: t("tour.steps.sectors.body") },
    { target: '[data-tour="filter-stage"]',    icon: TrendingUp,       title: t("tour.steps.stage.title"),     description: t("tour.steps.stage.body") },
    { target: '[data-tour="filter-headcount"]', icon: Users,           title: t("tour.steps.headcount.title"), description: t("tour.steps.headcount.body") },
    { target: '[data-tour="filter-smart"]',    icon: Zap,              title: t("tour.steps.smart.title"),     description: t("tour.steps.smart.body") },
    { target: '[data-tour="view-toggle"]',     icon: LayoutGrid,       title: t("tour.steps.view.title"),      description: t("tour.steps.view.body") },
    { target: '[data-tour="company-results"]', icon: GitCompare,       title: t("tour.steps.results.title"),   description: t("tour.steps.results.body") },
  ];

  const cityParam = searchParams.get("city") ?? "";
  const [cityFilter, setCityFilter] = useState(cityParam);

  // Deep link from an alert: /startups?company=<id> opens that company's
  // tearsheet straight away. The param is dropped on close so a refresh or
  // Back doesn't reopen it. A company approved minutes ago may not be in
  // startups_search until its next refresh — say so instead of doing nothing.
  const companyParam = searchParams.get("company");
  const [deepLinkMissing, setDeepLinkMissing] = useState(false);
  // The id of the open card, readable inside effects without making them depend on it.
  const tearsheetIdRef = useRef<string | null>(null);
  tearsheetIdRef.current = tearsheetStartup?.id ?? null;
  useEffect(() => {
    if (!companyParam) return;
    if (tearsheetIdRef.current === companyParam) return;   // opened from the list: already showing it
    let cancelled = false;
    fetchStartupListRowById(companyParam)
      .then((row) => {
        if (cancelled) return;
        if (row) setSelected(row);
        else setDeepLinkMissing(true);
      })
      .catch(() => { if (!cancelled) setDeepLinkMissing(true); });
    return () => { cancelled = true; };
  }, [companyParam]);
  useEffect(() => {
    if (!deepLinkMissing) return;
    const id = setTimeout(() => setDeepLinkMissing(false), 6000);
    return () => clearTimeout(id);
  }, [deepLinkMissing]);
  // Redesigned page: the address always names the open company, so refresh and "copy the URL" work.
  useEffect(() => {
    if (!uiV2 || !tearsheetStartup) return;
    if (searchParams.get("company") === tearsheetStartup.id) return;
    setSearchParams((p) => { p.set("company", tearsheetStartup.id); return p; }, { replace: true, preventScrollReset: true });
  }, [uiV2, tearsheetStartup?.id]);  // eslint-disable-line react-hooks/exhaustive-deps
  function dropCompanyParam() {
    if (searchParams.has("company")) setSearchParams((p) => { p.delete("company"); return p; }, { replace: true, preventScrollReset: true });
  }
  function closeTearsheet() {
    setSelected(null);
    if (searchParams.has("company")) {
      setSearchParams((p) => { p.delete("company"); return p; }, { replace: true, preventScrollReset: true });
    }
  }

  function toggleSelect(row: StartupListRow, e: React.MouseEvent) {
    e.stopPropagation();
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(row.id)) { next.delete(row.id); }
      else if (next.size < 3) { next.set(row.id, row); }
      return next;
    });
  }
  function addPeer(peer: StartupListRow) {
    setSelectedMap((prev) => {
      if (prev.size >= 3 || prev.has(peer.id)) return prev;
      const next = new Map(prev);
      next.set(peer.id, peer);
      return next;
    });
  }

  async function toggleWatchlistForSelected() {
    const [only] = Array.from(selected.values());
    if (!only) return;
    setWatchlistBusy(true);
    setWatchlistError(null);
    try {
      if (watchlist.has("startup", only.id)) await removeFromWatchlist("startup", only.id);
      else await addToWatchlist("startup", only.id);
      watchlist.refresh();
    } catch (err) {
      if (err instanceof Error && err.message.includes("signed in")) {
        navigate(`/login?next=${encodeURIComponent("/startups")}`);
      } else {
        setWatchlistError(watchlistErrorMessage(err));
      }
    } finally {
      setWatchlistBusy(false);
    }
  }

  // Per-card/per-tearsheet Save toggle. Only the ADD direction logs a
  // 'save' interaction (a positive signal) — un-saving is "never mind", not
  // a negative one, so it stays a plain watchlist removal. Best-effort on
  // the interaction log itself: a logging failure shouldn't block or error
  // out a save the user can already see succeeded in the UI.
  async function handleSaveToggle(row: StartupListRow) {
    setWatchlistError(null);
    try {
      if (watchlist.has("startup", row.id)) {
        await removeFromWatchlist("startup", row.id);
      } else {
        await addToWatchlist("startup", row.id);
        logInteraction({ startup_id: row.id, action_type: "save" }).catch(() => {});
      }
      watchlist.refresh();
    } catch (err) {
      if (err instanceof Error && err.message.includes("signed in")) {
        navigate(`/login?next=${encodeURIComponent("/startups")}`);
      } else {
        setWatchlistError(watchlistErrorMessage(err));
      }
    }
  }

  // Confirms a Pass from the reason modal: logs the interaction, then
  // permanently hides the company — both by adding it to passedIds (so the
  // server-side filter excludes it from now on) and by optimistically
  // dropping it from the current page's rows and closing its tearsheet if
  // it happened to be open, so the removal is instant rather than waiting
  // for the next fetch.
  async function handlePassConfirm(reason: PassReason) {
    const target = passReasonTarget;
    if (!target) return;
    setPassSubmitting(true);
    try {
      await logInteraction({ startup_id: target.id, action_type: "pass", pass_reason: reason });
      setPassedIds((prev) => new Set(prev).add(target.id));
      setRows((prev) => prev.filter((r) => r.id !== target.id));
      setSelected((cur) => (cur?.id === target.id ? null : cur));
      if (searchParams.get("company") === target.id) dropCompanyParam();
      setPassReasonTarget(null);
    } catch (err) {
      setWatchlistError(watchlistErrorMessage(err));
    } finally {
      setPassSubmitting(false);
    }
  }

  // Debounce free-text search 300ms so filters don't refire on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    fetchDistinctCountries().then(setCountries).catch(() => {});
  }, []);

  // Private Market is an unfiltered global discovery view by design — the
  // user's onboarding mandate is NOT applied as a default filter here (that
  // now happens exclusively in My Area's Thesis Matches section). This still
  // fetches mandate.sectors alone, for MatchScorePanel's "overlaps with your
  // mandate sector" context line on the (opt-in, non-filtering) match badge.
  useEffect(() => {
    fetchUserMandate()
      .then((mandate) => { if (mandate) setMandateSectors(mandate.sectors); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchUserWebhook()
      .then((w) => setHasCrmWebhook(Boolean(w?.enabled)))
      .catch(() => {});
  }, []);

  // One batch call per page of results (grid or table share `rows`), instead
  // of a per-card RPC — see fetchMatchScores. Stale results from the
  // previous page are cleared immediately so a fast filter change never
  // shows last page's scores against this page's companies.
  useEffect(() => {
    let cancelled = false;
    setMatchScores(new Map());
    const ids = rows.map((r) => r.id);
    if (ids.length === 0) return;
    fetchMatchScores(ids)
      .then((map) => { if (!cancelled) setMatchScores(map); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [rows]);

  useEffect(() => {
    fetchPassedStartupIds()
      .then((ids) => setPassedIds(new Set(ids)))
      .catch(() => {});
  }, []);

  function clearCityFilter() {
    setCityFilter("");
    setSearchParams((p) => { p.delete("city"); return p; });
  }
  function clearAll() {
    setSearch(""); setParentSector(""); setSubSector(""); setSubSectorTag(""); setCountry(""); setIsraelRelated(false);
    setStageSteps([]); setHeadcount("all"); setMomentum(false); setDensity("all");
    setFundedWithinDays(null);
    setValuationRange(EMPTY_RANGE); setRaisedRange(EMPTY_RANGE); setUpdatedWithinDays(null);
    clearCityFilter();
  }

  // Clicking a company's (single, main) Sector stat in its tearsheet closes
  // the tearsheet and filters the grid to every other company with that
  // same main sector — the sidebar's own parent-level filter, just
  // triggered from inside a company's own detail view. Clears
  // subSectorTag: the two axes are mutually exclusive (see its declaration).
  function handleFilterByMainSector(parent: string) {
    setSelected(null);
    dropCompanyParam();
    setSearch("");
    setSubSectorTag("");
    setParentSector(parent);
    setSubSector("");
  }

  // Clicking one of a company's (possibly several) Sub-Sector tag chips
  // filters the grid to every OTHER company sharing that exact tag,
  // regardless of what either company's own main sector is — an exact
  // match against the stored tag (sub_sector_names), not the sidebar's
  // keyword-based parent+child drill-down, so it stays correct even when
  // the tag belongs to a different parent tree than the viewed company's
  // own main sector (e.g. a biotech company also tagged "AI Agents").
  function handleFilterBySubSectorTag(tag: string) {
    setSelected(null);
    dropCompanyParam();
    setSearch("");
    setParentSector("");
    setSubSector("");
    setSubSectorTag(tag);
  }

  function applyQuickQuestion(q: QuickQuestion) {
    setSearch(""); setParentSector(q.parentSector ?? ""); setSubSector(""); setSubSectorTag(""); setCountry(""); setIsraelRelated(false);
    setStageStep(q.stageStep ?? "all"); setHeadcount(q.headcountStep ?? "all");
    setMomentum(q.momentum ?? false); setDensity(q.density ?? "all");
    setFundedWithinDays(q.fundedWithinDays ?? null);
    clearCityFilter();
  }

  const activeFilterCount = [
    search, parentSector, subSector, subSectorTag, countryFilter, cityFilter,
    israelRelated ? "1" : "",
    stageSteps.length > 0 ? "1" : "",
    headcountStep !== "all" ? "1" : "",
    momentumFilter ? "1" : "",
    densityFilter !== "all" ? "1" : "",
    fundedWithinDays != null ? "1" : "",
    rangeIsActive(valuationRange) ? "1" : "",
    rangeIsActive(raisedRange) ? "1" : "",
    updatedWithinDays != null ? "1" : "",
  ].filter(Boolean).length;

  // Everything the sidebar controls collapses into one filters object, which
  // is what actually drives the Supabase query — no in-memory dataset to
  // filter against exists anymore.
  const filters: StartupSearchFilters = useMemo(() => {
    const f: StartupSearchFilters = {};
    if (debouncedSearch) f.search = debouncedSearch;
    if (subSectorTag) {
      f.subSectorTag = subSectorTag;
    } else {
      if (parentSector) f.sectorParent = parentSector;
      if (parentSector && subSector) f.sectorSubKeywords = keywordsForSub(parentSector, subSector);
    }
    if (countryFilter) f.country = countryFilter;
    if (israelRelated) f.israelRelated = true;
    if (cityFilter) f.city = cityFilter;
    if (stageSteps.length > 0) {
      const rounds = stageRounds(stageSteps);
      if (rounds.length > 0) f.stageRoundTypes = rounds;
    }
    if (headcountStep !== "all") {
      const { min, max } = headcountRange(headcountStep);
      if (min != null) f.headcountMin = min;
      if (max != null) f.headcountMax = max;
    }
    if (momentumFilter) f.momentum = true;
    if (densityFilter !== "all") f.density = densityFilter;
    if (fundedWithinDays != null) f.fundedWithinDays = fundedWithinDays;
    if (rangeIsActive(valuationRange)) {
      if (valuationRange.min != null) f.valuationMin = valuationRange.min;
      if (valuationRange.max != null) f.valuationMax = valuationRange.max;
      f.valuationIncludeUnknown = valuationRange.includeUnknown;
    }
    if (raisedRange.min != null) f.raisedMin = raisedRange.min;
    if (raisedRange.max != null) f.raisedMax = raisedRange.max;
    if (updatedWithinDays != null) f.updatedWithinDays = updatedWithinDays;
    if (passedIds.size > 0) f.excludeStartupIds = Array.from(passedIds);
    return f;
  }, [debouncedSearch, parentSector, subSector, subSectorTag, countryFilter, israelRelated, cityFilter, stageSteps, headcountStep, momentumFilter, densityFilter, fundedWithinDays, valuationRange, raisedRange, updatedWithinDays, passedIds]);

  // Any filter change starts the user back on page 1.
  useEffect(() => { setPage(1); }, [filters, sort]);

  useEffect(() => {
    let cancelled = false;
    setRowsLoading(true); setLoadError(null);
    fetchStartupsPage(filters, page, sort)
      .then((data) => { if (!cancelled) setRows(data); })
      .catch((e) => { if (!cancelled) setLoadError(getErrorMessage(e)); })
      .finally(() => { if (!cancelled) setRowsLoading(false); });
    return () => { cancelled = true; };
  }, [filters, page, sort, refreshKey]);

  useEffect(() => {
    let cancelled = false;
    fetchStartupsCount(filters)
      .then((c) => { if (!cancelled) setTotalCount(c); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [filters, refreshKey]);

  const selectedStartups = useMemo(() => Array.from(selected.values()), [selected]);

  const pageCount = Math.max(1, Math.ceil(totalCount / STARTUPS_PAGE_SIZE));

  const currentStageLabel = stageLabel(STAGE_STEPS.find((s) => s.value === stageStep)?.label ?? "All", t);
  const currentHeadcountLabel = HEADCOUNT_STEPS.find((s) => s.value === headcountStep)?.label ?? "All";

  // Export pulls every row matching the current filters (not just the
  // visible page) with a dedicated fetch — `rows` only ever holds one
  // server-paginated page.
  async function handleExport(format: ExportFormat) {
    setExporting(true);
    setExportError(null);
    try {
      const allRows = await fetchStartupsForExport(filters);
      exportRows(allRows, STARTUP_EXPORT_COLUMNS, "alphamap-private-market", format);
    } catch (e) {
      setExportError(getErrorMessage(e));
    } finally {
      setExporting(false);
    }
  }

  // ── Redesigned page (?ui=2): the same state, shown through FilterBar / FilterDrawer / table ──
  const filterState: FilterState = {
    parentSector, subSector, subSectorTag, country: countryFilter, city: cityFilter, israelRelated,
    stageSteps, headcountStep, momentum: momentumFilter, density: densityFilter, fundedWithinDays,
    valuation: valuationRange, raised: raisedRange, updatedWithinDays,
  };
  const filterActions: FilterActions = {
    setSector: (parent, sub) => { setSubSectorTag(""); setParentSector(parent); setSubSector(sub); },
    setCountry,
    setStageSteps,
    setHeadcountStep: (v) => setHeadcount(v as HeadcountStep),
    setMomentum,
    setDensity,
    setValuation: (v) => setValuationRange(normalizeRange(v)),
    setRaised: (v) => setRaisedRange(normalizeRange(v)),
    setUpdatedWithinDays,
    clearOne: (id) => {
      switch (id) {
        case "search": setSearch(""); break;
        case "subSectorTag": setSubSectorTag(""); break;
        case "sector": setParentSector(""); setSubSector(""); break;
        case "stage": setStageSteps([]); break;
        case "country": setCountry(""); break;
        case "city": clearCityFilter(); break;
        case "israel": setIsraelRelated(false); break;
        case "headcount": setHeadcount("all"); break;
        case "valuation": setValuationRange(EMPTY_RANGE); break;
        case "raised": setRaisedRange(EMPTY_RANGE); break;
        case "funded": setFundedWithinDays(null); break;
        case "momentum": setMomentum(false); break;
        case "density": setDensity("all"); break;
        case "updated": setUpdatedWithinDays(null); break;
      }
    },
    clearAll,
  };
  const chips = buildChips({
    search, parentSector, subSector, subSectorTag, country: countryFilter, city: cityFilter, israelRelated,
    stageLabels: stageSteps.map((v) => stageLabel(STAGE_STEPS.find((s) => s.value === v)?.label ?? "", t)),
    headcountLabel: headcountStep !== "all" ? (HEADCOUNT_STEPS.find((h) => h.value === headcountStep)?.label ?? null) : null,
    momentum: momentumFilter, density: densityFilter, fundedWithinDays,
    valuation: valuationRange, raised: raisedRange, updatedWithinDays,
  }, (key, vars, fallback) => t(`startups.v2.${key}`, { defaultValue: fallback, ...vars }) as string);
  const selectedIds = useMemo(() => new Set(selected.keys()), [selected]);
  const tourStepsV2 = tourSteps.filter((st) => /search-input|view-toggle|company-results/.test(st.target));

  // Desktop, redesigned page: the company card is a column beside the list; phones keep the window.
  const panelOpen = uiV2 && !isMobile && !!tearsheetStartup;
  // Desktop, redesigned page: one workspace exactly as tall as the screen below the navigation bar.
  // The list and the company card each scroll inside their own box, so both always reach the bottom
  // of the screen and nothing is left hanging below them.
  const workspace = uiV2 && !isMobile;
  const renderTearsheet = (layout: "modal" | "panel") => tearsheetStartup && (
    <TearsheetModal
      startup={tearsheetStartup}
      onClose={closeTearsheet}
      onNavigate={(row) => setSelected(row)}
      onFilterByMainSector={handleFilterByMainSector}
      onFilterBySubSectorTag={handleFilterBySubSectorTag}
      saved={watchlist.has("startup", tearsheetStartup.id)}
      onSave={() => handleSaveToggle(tearsheetStartup)}
      onOpenPass={() => setPassReasonTarget(tearsheetStartup)}
      mandateSectors={mandateSectors}
      hasCrmWebhook={hasCrmWebhook}
      redesign={uiV2}
      layout={layout}
    />
  );

  const resultsContent = (
    <>
            {loadError && rows.length === 0 ? (
              <div className="flex flex-col items-center py-24 gap-3 text-center">
                <AlertCircle className="w-8 h-8 text-red-400" />
                <p className="text-sm font-semibold text-[#0F172A]">{t("startups.failedToLoad")}</p>
                <p className="text-xs text-gray-400 max-w-xs">{loadError}</p>
              </div>
            ) : rowsLoading && rows.length === 0 ? (
              <div className="flex items-center justify-center py-32"><Loader2 className="w-6 h-6 text-[#F59E0B] animate-spin" /></div>
            ) : rows.length === 0 && activeFilterCount === 0 ? (
              <div className="flex flex-col items-center justify-center py-32 text-center">
                <div className="w-16 h-16 rounded-lg bg-amber-50 flex items-center justify-center mb-6"><Rocket className="w-7 h-7 text-[#F59E0B]" /></div>
                <h2 className="text-xl font-bold text-[#0F172A] mb-3">{t("startups.noStartupsYet")}</h2>

              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center py-20 gap-3 text-center">
                <Building2 className="w-8 h-8 text-gray-300" />
                <p className="text-sm font-semibold text-gray-400">{t("startups.noCompaniesMatch")}</p>
                <button onClick={clearAll} className="text-xs text-gray-500 font-semibold hover:text-rose-600 transition-colors">{t("startups.clearAllFilters")}</button>
                {/* Not in AlphaMap: the same "check a company" as My Area (same service, limits and privacy). */}
                {debouncedSearch.trim().length >= 2 && (
                  <div className="mt-4 max-w-sm rounded-xl border border-gray-200 bg-white px-5 py-4">
                    <p className="text-sm text-gray-600">{t("startups.checkPrompt", { name: debouncedSearch.trim() })}</p>
                    <button onClick={() => setCheckName(debouncedSearch.trim())}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1e293b]">
                      <ScanSearch className="h-4 w-4" />{t("startups.checkIt", { name: debouncedSearch.trim() })}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className={workspace ? "relative flex flex-col h-full min-h-0" : "relative"}>
                {rowsLoading && (
                  <div className="absolute inset-0 z-10 flex items-start justify-center pt-16 bg-white/50 backdrop-blur-[1px] rounded-[10px] transition-opacity">
                    <Loader2 className="w-5 h-5 text-[#F59E0B] animate-spin" />
                  </div>
                )}
                {viewMode === "grid" || (uiV2 && isMobile) ? (
                  <div className={`${workspace ? "flex-1 min-h-0 overflow-y-auto pb-1 auto-rows-max content-start " : ""}grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 transition-opacity duration-150 ${rowsLoading ? "opacity-40" : "opacity-100"}`}>
                    {rows.map((s, i) => (
                      <StartupCard key={s.id} startup={s} onSelect={() => setSelected(s)}
                        selected={selected.has(s.id)} onToggleSelect={(e) => toggleSelect(s, e)}
                        saved={watchlist.has("startup", s.id)}
                        onSave={(e) => { e.stopPropagation(); handleSaveToggle(s); }}
                        onOpenPass={(e) => { e.stopPropagation(); setPassReasonTarget(s); }}
                        matchResult={matchScores.get(s.id)}
                        dataTour={i === 0 ? "company-results" : undefined} />
                    ))}
                  </div>
                ) : uiV2 ? (
                  <div className={workspace ? "flex-1 min-h-0" : ""}>
                  <StartupsTable
                    fill={workspace}
                    rows={rows} sort={sort} density={density} loading={rowsLoading}
                    onSort={(k: StartupSortKey) => setSort((cur) => nextSort(cur, k))}
                    selectedIds={selectedIds}
                    onToggleSelect={toggleSelect}
                    onSelect={(row) => setSelected(row)}
                    isSaved={(row) => watchlist.has("startup", row.id)}
                    onSave={handleSaveToggle}
                    onPass={(row) => setPassReasonTarget(row)}
                    matchScores={matchScores}
                    narrow={panelOpen}
                    activeId={tearsheetStartup?.id ?? null}
                  />
                  </div>
                ) : (
                  <div className={`bg-white rounded-[10px] border border-gray-100 shadow-[0_4px_20px_rgba(0,0,0,0.04)] overflow-hidden transition-opacity duration-150 ${rowsLoading ? "opacity-40" : "opacity-100"}`}>
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-gray-100 bg-[#F8FAFC]">
                            {["", "Company", "Stage", "Location", "Valuation", "Raised", "Employees", "Founders", "Match", ""].map((h, i) => (
                              <th key={i} className="text-left text-[9px] font-black text-gray-400 uppercase tracking-widest py-3 px-4 first:pl-5 first:pr-1 whitespace-nowrap">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((s, i) => (
                            <StartupTableRow key={s.id} startup={s} onSelect={() => setSelected(s)}
                              selected={selected.has(s.id)} onToggleSelect={(e) => toggleSelect(s, e)}
                              saved={watchlist.has("startup", s.id)}
                              onSave={(e) => { e.stopPropagation(); handleSaveToggle(s); }}
                              onOpenPass={(e) => { e.stopPropagation(); setPassReasonTarget(s); }}
                              matchResult={matchScores.get(s.id)}
                              dataTour={i === 0 ? "company-results" : undefined} />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                <div className={workspace ? "flex-none" : ""}>
                  <Pagination page={page} pageCount={pageCount} onChange={setPage} />
                </div>
              </div>
            )}
    </>
  );

  return (
    <Layout>
     <div className={workspace ? "mx-auto w-full max-w-[1760px] h-[calc(100vh-4rem)] flex" : ""}>
      <div className={workspace ? "flex-1 min-w-0 min-h-0 flex flex-col" : ""}>

      {/* ── Top bar: search + quick questions + help + view toggle ───────── */}
      <div className={`mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-8 flex-none ${workspace ? "pt-4 pb-1" : "pt-6 pb-2"}`}>
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 max-w-xl">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-300" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("startups.searchCompanies")}
              data-tour="search-input"
              className="w-full pl-8 pr-8 py-2 text-sm bg-white border border-gray-200 text-[#0F172A] placeholder-gray-400 rounded-lg focus:outline-none focus:border-gray-300 focus:ring-2 focus:ring-[#0F172A]/10 transition-all"
            />
            {search && (
              <button onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-300 hover:text-gray-500"><X className="w-3.5 h-3.5" /></button>
            )}
          </div>

          <QuickQuestionsMenu questions={QUICK_QUESTIONS} onSelect={applyQuickQuestion} />

          <ExportMenu
            onExport={handleExport}
            rowCount={totalCount}
            exporting={exporting}
            error={exportError}
            note={totalCount > EXPORT_ROW_CAP ? t("common.exportCapped", { cap: EXPORT_ROW_CAP }) : undefined}
          />

          <button
            onClick={() => setTourOpen(true)}
            title={t("tour.takeTour")}
            aria-label={t("tour.takeTour")}
            className="p-2 rounded-lg bg-white border border-gray-200 text-gray-500 hover:text-[#0F172A] hover:bg-gray-50 transition-all flex-none"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
          <div data-tour="view-toggle" className="flex items-center bg-gray-100 border border-gray-200 rounded-lg p-1 flex-none">
            <button onClick={() => setView("grid")} className={`p-1.5 rounded-lg transition-all ${viewMode === "grid" ? "bg-white text-[#0F172A] shadow-sm" : "text-gray-400 hover:text-[#0F172A]"}`}><LayoutGrid className="w-4 h-4" /></button>
            <button onClick={() => setView("list")} className={`p-1.5 rounded-lg transition-all ${viewMode === "list" ? "bg-white text-[#0F172A] shadow-sm" : "text-gray-400 hover:text-[#0F172A]"}`}><List className="w-4 h-4" /></button>
          </div>
        </div>
      </div>

      {/* ── Sidebar + main content (shared SideFilterLayout shell) ───────── */}
      {uiV2 ? (
        <div className={workspace
          ? `flex-1 min-h-0 flex flex-col space-y-3 px-4 sm:px-6 lg:px-8 pt-3 ${selected.size >= 1 ? "pb-20" : "pb-4"}`
          : `mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8 pt-3 space-y-3 ${selected.size >= 1 ? "pb-28" : "pb-10"}`}>
          <FilterBar
            state={filterState} actions={filterActions} countries={countries} headcountSteps={HEADCOUNT_STEPS}
            activeCount={activeFilterCount} onOpenDrawer={() => setDrawerOpen(true)}
            density={density} onDensity={setTableDensity}
          />
          <FilterChips chips={chips} onClear={filterActions.clearOne} onClearAll={clearAll} />
          <p className="text-am-caption text-am-ink-3 tabular-nums" aria-live="polite">
            {t("startups.v2.companyCount", { defaultValue: "{{count}} companies", count: totalCount.toLocaleString() })}
          </p>
          <div className={workspace ? "flex-1 min-h-0" : ""}>{resultsContent}</div>
        </div>
      ) : (
      <SideFilterLayout
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={t("startups.searchCompanies")}
        hideSearchBox
        activeFilterCount={activeFilterCount}
        onClearAll={clearAll}
        extraBottomPadding={selected.size >= 1}
        filters={
          <>
              <FilterAccordion dataTour="filter-sectors" title={t("startups.sectors")} defaultOpen
                badge={parentSector ? <FilterBadge>{sectorLabel(subSector || parentSector, t)}</FilterBadge> : undefined}>
                <HierarchicalSectorFilter
                  parentSector={parentSector} onParentChange={(p) => { setSubSectorTag(""); setParentSector(p); }}
                  subSector={subSector}       onSubChange={(s) => { setSubSectorTag(""); setSubSector(s); }}
                />
              </FilterAccordion>

              {subSectorTag && (
                <FilterAccordion title="Also Tagged" defaultOpen
                  badge={<FilterBadge>{sectorLabel(subSectorTag, t)}</FilterBadge>}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-gray-500 leading-relaxed">
                      Showing every company also tagged <strong className="text-[#0F172A]">{sectorLabel(subSectorTag, t)}</strong>
                      {PARENT_BY_SUB_SECTOR[subSectorTag] ? ` (under ${sectorLabel(PARENT_BY_SUB_SECTOR[subSectorTag], t)})` : ""}.
                    </p>
                    <button
                      onClick={() => setSubSectorTag("")}
                      className="flex-none text-[11px] font-semibold text-gray-400 hover:text-rose-600 transition-colors"
                    >
                      Clear
                    </button>
                  </div>
                </FilterAccordion>
              )}

              <FilterAccordion title={t("startups.countries")} defaultOpen={false}
                badge={countryFilter || israelRelated
                  ? <FilterBadge>{[israelRelated ? t("startups.origin.israelRelated") : null, countryFilter || null].filter(Boolean).join(" · ")}</FilterBadge>
                  : undefined}>
                <label className="flex items-start gap-2 mb-3 px-1 cursor-pointer select-none">
                  <input type="checkbox" checked={israelRelated} onChange={(e) => setIsraelRelated(e.target.checked)}
                    className="mt-0.5 accent-[#0F172A]" />
                  <span>
                    <span className="block text-xs font-semibold text-gray-700">{t("startups.origin.israelRelated")}</span>
                    <span className="block text-[10px] text-gray-400 leading-snug">{t("startups.origin.israelRelatedHint")}</span>
                  </span>
                </label>
                <CountryFilterList countries={countries} value={countryFilter} onChange={setCountry} />
              </FilterAccordion>

              <FilterAccordion dataTour="filter-stage" title={t("startups.fundingStage")} defaultOpen
                badge={stageStep !== "all" ? <FilterBadge>{currentStageLabel}</FilterBadge> : undefined}>
                <StepSlider steps={STAGE_STEPS} value={stageStep} onChange={(v) => setStageStep(v as StageStep)} />
              </FilterAccordion>

              <FilterAccordion dataTour="filter-headcount" title={t("startups.headcount")} defaultOpen
                badge={headcountStep !== "all" ? <FilterBadge>{currentHeadcountLabel}</FilterBadge> : undefined}>
                <StepSlider steps={HEADCOUNT_STEPS} value={headcountStep} onChange={(v) => setHeadcount(v as HeadcountStep)} />
              </FilterAccordion>

              <div data-tour="filter-smart">
              <FilterAccordion title={t("startups.financialMomentum")} defaultOpen={false}
                badge={momentumFilter ? <FilterBadge>{t("startups.on")}</FilterBadge> : undefined}>
                <div className="flex items-center justify-between gap-2">
                  <button
                    onClick={() => setMomentum((v) => !v)}
                    className={`flex-1 flex items-center gap-1.5 px-3 py-2 rounded-[10px] text-xs font-semibold border transition-all ${
                      momentumFilter
                        ? "bg-emerald-50 border-emerald-400/60 text-emerald-700"
                        : "bg-gray-50 border-gray-100 text-gray-500 hover:border-gray-300 hover:text-[#0F172A]"
                    }`}
                  >
                    <Zap className={`w-3.5 h-3.5 flex-none ${momentumFilter ? "text-emerald-600" : "text-gray-400"}`} />
                    Raised + growing (6mo)
                    {momentumFilter && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 flex-none ml-auto" />}
                  </button>
                  <InfoTooltip content="Filters for companies that raised capital in the last 6 months AND achieved ≥20% headcount growth (via trend tracking)." align="right" />
                </div>
              </FilterAccordion>

              <FilterAccordion title="Competitive Density" defaultOpen={false}
                badge={densityFilter !== "all" ? <FilterBadge>{densityFilter === "crowded" ? "Crowded" : "Blue Ocean"}</FilterBadge> : undefined}>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 flex items-center bg-gray-50 border border-gray-100 rounded-[10px] p-0.5 gap-0.5">
                    {([ ["all", "All"], ["crowded", "Crowded"], ["blue-ocean", "Blue Ocean"] ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        onClick={() => setDensity(val)}
                        className={`flex-1 px-2 py-1.5 rounded-[7px] text-[10px] font-semibold transition-all whitespace-nowrap ${
                          densityFilter === val
                            ? "bg-[#0F172A] text-white shadow-sm"
                            : "text-gray-500 hover:text-[#0F172A]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <InfoTooltip content="Categorizes market space by peer density: 'Crowded' identifies companies with several peers in the same sector and funding stage. 'Blue Ocean' identifies highly differentiated companies with few or no peers." align="right" />
                </div>
              </FilterAccordion>
              </div>

              {cityFilter && (
                <div className="py-4">
                  <button onClick={clearCityFilter} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-[#0F172A] text-white hover:bg-[#1e293b] transition-all">
                    <MapPin className="w-3 h-3" />{cityFilter}<X className="w-3 h-3 ml-0.5" />
                  </button>
                </div>
              )}
          </>
        }
      >
        {resultsContent}
      </SideFilterLayout>
      )}
      </div>
      {panelOpen && (
        <aside aria-label={t("startups.v2.companyPanel", { defaultValue: "Company" })}
          className="flex-none w-[min(640px,48vw)] h-full py-4 pe-4 lg:pe-8">
          {renderTearsheet("panel")}
        </aside>
      )}
     </div>

      <ProductTour steps={uiV2 ? tourStepsV2 : tourSteps} open={tourOpen} onClose={closeTour} />
      {checkName !== null && <CheckCompanyDialog initial={{ ...emptyCheckForm(), name: checkName }} onClose={() => setCheckName(null)} />}

      {tearsheetStartup && !panelOpen && renderTearsheet("modal")}

      {showCompare && selectedStartups.length >= 2 && (
        <CompareModal startups={selectedStartups}
          onClose={() => setShowCompare(false)} onAddPeer={addPeer} />
      )}

      {passReasonTarget && (
        <PassReasonModal
          startup={passReasonTarget}
          onClose={() => setPassReasonTarget(null)}
          onConfirm={handlePassConfirm}
          submitting={passSubmitting}
        />
      )}

      {deepLinkMissing && (
        <div role="status" className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md flex items-start gap-2 px-4 py-3 rounded-[8px] bg-[#0F172A] text-white text-xs shadow-lg">
          <AlertCircle className="w-4 h-4 flex-none mt-0.5 text-amber-300" />
          <span>{t("startups.deepLinkMissing")}</span>
        </div>
      )}

      {/* ── Floating Compare FAB ────────────────────────────────────────── */}
      {!uiV2 && selected.size >= 1 && (
        <div className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] right-6 z-40 flex flex-col items-end gap-2.5">
          {watchlistError && (
            <div className="flex items-center gap-1.5 max-w-[280px] px-3.5 py-2 rounded-[8px] text-[11px] font-semibold bg-rose-950/90 border border-rose-800/60 text-rose-300 backdrop-blur-sm shadow-[0_4px_20px_rgba(0,0,0,0.45)]">
              <AlertCircle className="w-3.5 h-3.5 flex-none" />
              {watchlistError}
            </div>
          )}
          {/* Add/Remove Watchlist — only while exactly one item is selected;
              with 2+ selected the intent shifts to comparing, not tracking. */}
          {selected.size === 1 && (() => {
            const only = Array.from(selected.values())[0];
            const tracked = watchlist.has("startup", only.id);
            return (
              <button
                onClick={toggleWatchlistForSelected}
                disabled={watchlistBusy}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-[8px] text-xs font-bold transition-all duration-200 backdrop-blur-sm shadow-[0_4px_20px_rgba(0,0,0,0.45)] disabled:opacity-60 ${
                  tracked
                    ? "bg-emerald-950/80 border border-emerald-800/60 text-emerald-300 hover:border-emerald-600"
                    : "bg-[#0b1626]/90 border border-[#1a2a3f] text-slate-300 hover:text-white hover:border-slate-500"
                }`}
              >
                {watchlistBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : tracked ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {tracked ? "In My Watchlist" : "Add to Watchlist"}
              </button>
            );
          })()}

          <div className="flex items-center gap-2">
            {/* Clear selection */}
            <button
              onClick={() => setSelectedMap(new Map())}
              title="Clear selection"
              className="w-9 h-9 flex items-center justify-center rounded-full bg-[#0b1626]/90 backdrop-blur-sm border border-[#1a2a3f] text-slate-500 hover:text-white hover:border-slate-500 transition-all shadow-[0_4px_20px_rgba(0,0,0,0.5)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            {/* Compare button */}
            <button
              onClick={() => { if (selected.size >= 2) setShowCompare(true); }}
              className={`flex items-center gap-2.5 px-5 py-3.5 rounded-[10px] text-sm font-bold transition-all duration-200 ${
                selected.size >= 2
                  ? "bg-blue-600 text-white shadow-[0_8px_40px_rgba(37,99,235,0.45)] hover:bg-blue-500 hover:shadow-[0_12px_48px_rgba(37,99,235,0.5)] hover:scale-[1.02]"
                  : "bg-[#0b1626]/90 backdrop-blur-sm border border-[#1a2a3f] text-slate-400 shadow-[0_4px_24px_rgba(0,0,0,0.45)] cursor-default"
              }`}
            >
              <GitCompare className="w-4 h-4 flex-none" />
              {selected.size >= 2
                ? `Compare (${selected.size})`
                : `Select ${2 - selected.size} more…`}
            </button>
          </div>
        </div>
      )}

      {uiV2 && (
        <>
          <FilterDrawer
            open={drawerOpen} onOpenChange={setDrawerOpen} state={filterState} actions={filterActions}
            countries={countries} headcountSteps={HEADCOUNT_STEPS} totalCount={totalCount}
          />
          <SelectionBar
            count={selected.size}
            singleSaved={selected.size === 1 && watchlist.has("startup", Array.from(selected.keys())[0])}
            busy={watchlistBusy} error={watchlistError}
            onClear={() => setSelectedMap(new Map())}
            onWatch={toggleWatchlistForSelected}
            onCompare={() => { if (selected.size >= 2) setShowCompare(true); }}
          />
        </>
      )}

    </Layout>
  );
}
