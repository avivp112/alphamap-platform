#!/usr/bin/env node
/**
 * scripts/acquired_rules_compare.ts — how many of the purchases of batch 9 the two versions of the purchase rules keep (owner, 2026-12-02). Runs the gate's own purchase check (scripts/regression.ts acquired: the companies with a reviewed
 * purchase, run again from the recordings, each compared with the reviewed value) three times and prints the three results side by side:
 *   off — no rules (ACQUISITION_RULES=off): the check as it was;   v1 — the first version (identity: a mismatch stops; direction: a party's release alone);   v2 — the second version (identity "ok" only; direction: a party's release
 *   or two independent outlets, never a site that gathers news).
 * Each run costs what the check costs (the model calls the recordings lack are made live, the cap of the check is on); nothing is written. Needs what the check needs: the recordings, pilot_batch_9.json, baseline/, and REPORT=<the reviewed
 * dry report of batch 9>.
 *   REPORT=batch9_dry_report.csv npx tsx scripts/acquired_rules_compare.ts          (MODES=off,v2 to run fewer)
 */
import { spawnSync } from "child_process";
import { writeFileSync } from "fs";
const modes = (process.env.MODES ?? "off,v1,v2").split(",").map((x) => x.trim()).filter(Boolean);
const results = new Map<string, { reviewed: number; identical: number; different: number; lost: number; cost: string; lostLines: string[]; sameCompanies: Set<string> }>();
for (const m of modes) {
  console.log(`\n══ ${m} ══`);
  const env = { ...process.env, ...(m === "v2" ? {} : { ACQUISITION_RULES: m }) } as Record<string, string>;
  if (m === "v2") delete env.ACQUISITION_RULES;
  delete env.HOLD_STATUS_CHANGES;
  const r = spawnSync("npx", ["tsx", "scripts/regression.ts", "acquired"], { env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  writeFileSync(`acquired_rules_${m}.log`, out);
  const sum = out.match(/purchases of batch 9: (\d+) reviewed · identical (\d+) · different (\d+) · lost (\d+)(?: · NOT RUN (\d+))? · cost \$([\d.]+)/);
  const bad = [...out.matchAll(/❌ (?:LOST|DIFFERENT) \[Tier 1\] ([^:]+):/g)].map((x) => x[1].trim());
  if (!sum) { console.log(`   no summary line — see acquired_rules_${m}.log (exit ${r.status})`); continue; }
  results.set(m, { reviewed: +sum[1], identical: +sum[2], different: +sum[3], lost: +sum[4], cost: sum[6], lostLines: [...bad, ...[...out.matchAll(/NOT RUN \[not a loss[^\]]*\] ([^:]+):/g)].map((x) => `${x[1].trim()} (not run)`)], sameCompanies: new Set() });
  console.log(`   reviewed ${sum[1]} · identical ${sum[2]} · different ${sum[3]} · lost ${sum[4]}${sum[5] ? ` · NOT RUN ${sum[5]}` : ""} · cost $${sum[6]}   (log: acquired_rules_${m}.log)`);
}
console.log(`\nmode   reviewed  kept (identical)  different  lost`);
for (const [m, r] of results) console.log(`${m.padEnd(6)} ${String(r.reviewed).padStart(8)} ${String(r.identical).padStart(16)} ${String(r.different).padStart(10)} ${String(r.lost).padStart(5)}`);
const all = new Set([...results.values()].flatMap((r) => r.lostLines));
if (all.size) { console.log(`\ncompany                      ${[...results.keys()].map((m) => m.padEnd(6)).join(" ")}  (✓ found again identical, ✗ lost or different)`); for (const c of [...all].sort()) console.log(`${c.padEnd(28)} ${[...results.entries()].map(([, r]) => (r.lostLines.includes(c) ? "✗" : "✓").padEnd(6)).join(" ")}`); }
