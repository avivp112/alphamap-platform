#!/usr/bin/env node
/**
 * scripts/why_founded_year.ts — what became of the founding year in a run's log (READS a log only, free; owner, 2026-11-27). Companies are the "── name (id) ──" blocks. Each is put in the first category that fits:
 * written from the profile or the company's site or an article (the 📅 / "Founded" lines), dropped (🚫 founded_year … with its reason), a hint no allowed source confirmed, or nothing in the log at all.
 * Prints the count of each category and 3 examples with the line that decided them.  LOG=dry10.log npx tsx scripts/why_founded_year.ts
 */
import { readFileSync } from "fs";
const t = readFileSync(process.env.LOG ?? "dry10.log", "utf8");
const parts = t.split(/^(?=── .+? \([0-9a-f-]{36}\) ──)/m).filter((b) => /^── /.test(b));
const cats = new Map<string, Array<{ name: string; line: string }>>();
for (const b of parts) {
  const name = b.match(/^── (.+?) \(/)![1], lines = b.split("\n");
  const pick = (re: RegExp) => lines.find((l) => re.test(l));
  let cat = "nothing in the log (the model proposed no year and no site or article statement was found)", line = "";
  const w = pick(/📅\s+Founded/), d = pick(/🚫\s+founded_year/), h = pick(/💡\s+founded_year hint/), reg = pick(/Register .*Founded \d{4}/), sk = pick(/already has|on file/);
  if (/Already complete|nothing to fill|not enriched|archiv|no_data|low_evidence/i.test(b.slice(0, 600)) && !w && !d && !h) cat = "company not processed or already complete";
  if (w) { cat = "written (own site / article statement)"; line = w; }
  else if (reg) { cat = "written (register)"; line = reg; }
  else if (d) { cat = `dropped: ${(d.match(/not written — (.{0,60})/)?.[1] ?? d).replace(/".*/, "").trim()}`; line = d; }
  else if (h) { cat = "hint not confirmed by an allowed source"; line = h; }
  void sk;
  (cats.get(cat) ?? cats.set(cat, []).get(cat)!).push({ name, line: line.trim().slice(0, 220) });
}
console.log(`${parts.length} companies in ${process.env.LOG ?? "dry10.log"}`);
for (const [c, xs] of [...cats].sort((a, b) => b[1].length - a[1].length)) { console.log(`\n${String(xs.length).padStart(4)} × ${c}`); for (const x of xs.slice(0, 3)) console.log(`      ${x.name}${x.line ? ` — ${x.line}` : ""}`); }
