#!/usr/bin/env node
/**
 * scripts/why_acquired_missed.ts — why a reviewed purchase of batch 9 is not found again (READS only; the database for the website on file; owner, 2026-12-02: Buildium, CheckMarket, Enso, Spaceship, GoCardless, SpearUAV, Aperio).
 * For each company, in the order of the road a purchase takes: 1 SEARCH — what the company's cached searches (cache/enrich_v2/<id>.json) returned that speaks of a purchase of it (the reviewed article among them, or not);
 * 2 SELECTION — which of those the run's own log shows as news accepted or refused (regression/out/acquired_9/run.log, the last run of the check); 3 EXTRACTION — what the buyer-reader (acquirerIn) makes of each
 * headline: a buyer, or nothing; 4 IDENTITY — the domains of the results that name the company, the website on file, the lines of the log about identity. Nothing is changed.
 *   COMPANIES="Buildium,CheckMarket,Enso,Spaceship,GoCardless,SpearUAV,Aperio" REPORT=batch9_dry_report.csv npx tsx scripts/why_acquired_missed.ts
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "fs";
import { parseCsv } from "../lib/enrichment/acceptance.ts";
import { acquirerIn } from "../lib/enrichment/acquisition.ts";
const names = (process.env.COMPANIES ?? "Buildium,CheckMarket,Enso,Spaceship,GoCardless,SpearUAV,Aperio").split(",").map((x) => x.trim()).filter(Boolean);
const fold = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const PURCHASE = /\b(acqui\w*|buys?|bought|purchas\w*|takeover|take over|takes over|merge\w*|combine|combination|joins|stake|snaps up|sold to|sale of|to be acquired|agreed to)\b/i;
const pilot = (JSON.parse(readFileSync("pilot_batch_9.json", "utf8")) as { companies: Array<{ id: string; name: string }> }).companies;
const rep = existsSync(process.env.REPORT ?? "batch9_dry_report.csv") ? (() => { const [h, ...b] = parseCsv(readFileSync(process.env.REPORT ?? "batch9_dry_report.csv", "utf8").replace(/^﻿/, "")); return b.map((r) => Object.fromEntries(h.map((c, i) => [c, r[i] ?? ""]))) as Array<Record<string, string>>; })() : [];
const LOG = process.env.LOG ?? "regression/out/acquired_9/run.log";
const runLog = existsSync(LOG) ? readFileSync(LOG, "utf8").split("\n") : [];
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
(async () => {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const db = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  for (const n of names) {
    const cs = pilot.filter((c) => fold(c.name) === fold(n));
    if (!cs.length) { console.log(`\n══ ${n}: not in pilot_batch_9.json`); continue; }
    for (const c of cs) {
      console.log(`\n══ ${c.name} (${c.id}) ══`);
      const reviewed = rep.find((r) => r.company_id === c.id && r.field === "acquired");
      console.log(`reviewed purchase: ${reviewed ? `${reviewed.after}\n   source: ${reviewed.source_url}\n   quote: "${reviewed.quote.slice(0, 160)}"` : "(none in the report)"}`);
      let site = "(no database)";
      if (db) { const { data } = await db.from("startups").select("website, status, acquired_by, exit_date, country, description").eq("id", c.id).maybeSingle(); site = data ? `website ${data.website} · status ${data.status} · acquired_by ${data.acquired_by ?? "—"} · exit ${data.exit_date ?? "—"} · country ${data.country ?? "—"}\n   description on file: ${String(data.description ?? "").slice(0, 140)}` : "(not in the database)"; }
      console.log(`on file: ${site}`);
      // 1 SEARCH
      const f = `cache/enrich_v2/${c.id}.json`;
      const hits: Array<{ title: string; url: string; snippet: string }> = [];
      const named = new Map<string, number>();
      if (existsSync(f)) {
        const data = JSON.parse(readFileSync(f, "utf8")) as Record<string, { value: unknown }>;
        for (const [k, v] of Object.entries(data)) {
          if (!/^(serper|serper_news|jina_search|tavily):/.test(k) || !Array.isArray(v.value)) continue;
          for (const r of v.value as Array<{ title?: string; url?: string; content?: string }>) {
            const t = `${r.title ?? ""}`, s = `${r.content ?? ""}`;
            if (!fold(`${t} ${s}`).includes(fold(c.name))) continue;
            named.set(host(r.url ?? ""), (named.get(host(r.url ?? "")) ?? 0) + 1);
            if (PURCHASE.test(t) && !hits.some((h) => h.url === r.url)) hits.push({ title: t, url: r.url ?? "", snippet: s.slice(0, 140) });
          }
        }
        console.log(`1 SEARCH: ${hits.length} result(s) name the company and speak of a purchase${reviewed ? `; the reviewed article ${reviewed.source_url && hits.some((h) => h.url === reviewed.source_url) ? "IS among them" : "is NOT among them"}` : ""}`);
        for (const h of hits.slice(0, 8)) console.log(`   • ${h.title.slice(0, 110)}\n     ${h.url}`);
      } else console.log(`1 SEARCH: no ${f} (the cache of the run is not here)`);
      // 3 EXTRACTION on each headline
      if (hits.length) {
        console.log("3 EXTRACTION (what the buyer-reader makes of each headline):");
        for (const h of hits.slice(0, 8)) { const a = acquirerIn(h.title, c.name); console.log(`   ${a ? "✓" : "✗"} ${h.title.slice(0, 100)}${a ? `  → ${a.acquirer}${a.majority ? " (majority)" : ""}` : ""}`); }
      }
      // 4 IDENTITY
      const top = [...named].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([h, k]) => `${h}×${k}`).join(", ");
      console.log(`4 IDENTITY: domains of the results that name "${c.name}": ${top || "none"}`);
      // 2 SELECTION: the run's own lines
      const at = runLog.findIndex((l) => l.startsWith("── ") && l.includes(c.id));
      if (at >= 0) {
        let end = runLog.findIndex((l, i) => i > at && /^── .+ \([0-9a-f-]{36}\) ──/.test(l)); if (end < 0) end = runLog.length;
        const block = runLog.slice(at, end).filter((l) => /🏁|acquisition|acquired|acquires|🚫  (news|Acquired)|identity|ambigu|another company|not about|REPLAY MISS|would write news|🧭|🧹|🚦/i.test(l)).map((l) => l.trim().slice(0, 190));
        console.log(`2 SELECTION (the last run's own lines): ${block.length ? "\n   " + block.slice(0, 22).join("\n   ") : "none about a purchase"}`);
      } else console.log(`2 SELECTION: no block of this company in ${LOG}${runLog.length ? "" : " (the file is missing or empty)"}`);
    }
  }
})();
