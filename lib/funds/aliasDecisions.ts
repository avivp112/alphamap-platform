/**
 * lib/funds/aliasDecisions.ts — Aviv's decisions (review_top_decided.csv, queue_*.csv) → a draft fund_name_aliases. Pure; no I/O.
 *
 * Grammar (owner, 2026-11-28):
 *   decision            "separate" = canonical entity · "same: X" = alias of X · "not_institution" = out
 *   candidate_decisions "<name> → same" (same entity as the row's canonical; if the row is "same: X", then X) · "→ same: X" · "→ separate" (never merged)
 *                       "→ לבדוק" (stays a candidate pair) · "→ not_institution" · "→ פיצול" (two investors in one name)
 * A "separate" is relative to the row it sits on. A real contradiction is one alias that is sent to two different final canonicals.
 * Anything marked "לבדוק" — also inside "same: X (לבדוק)" — is NOT merged.
 */
import { investorKey } from "./investorNames.ts";

export interface Dec { kind: "separate" | "same" | "check" | "not_institution" | "split" | "none"; target?: string; hint?: string; raw: string }
const HEB = /[֐-׿]/;
const stripHebParen = (s: string) => s.replace(/\s*\([^)]*[֐-׿][^)]*\)\s*$/, "").trim();

export function parseDecision(raw: string): Dec {
  const s = (raw ?? "").trim();
  if (!s) return { kind: "none", raw: s };
  if (/^not_institution/i.test(s)) return { kind: "not_institution", raw: s };
  if (/^פיצול/.test(s)) return { kind: "split", raw: s, hint: s.replace(/^פיצול\s*:?\s*/, "") };
  if (/^לבדוק/.test(s)) return { kind: "check", raw: s, hint: s.replace(/^לבדוק\s*:?\s*/, "") };
  if (/^same/i.test(s)) {
    const m = /^same\s*:\s*(.+)$/i.exec(s);
    return { kind: HEB.test(s) && /לבדוק/.test(s) ? "check" : "same", target: m ? stripHebParen(m[1]) : undefined, raw: s, hint: /לבדוק/.test(s) ? "לבדוק" : undefined };
  }
  if (/^separate/i.test(s)) { const m = /\(([^)]*)\)/.exec(s); return { kind: "separate", raw: s, hint: m?.[1] }; }
  return { kind: "none", raw: s };
}

export interface CandidateDecision { name: string; dec: Dec }
export function parseCandidateDecisions(cell: string): CandidateDecision[] {
  return (cell ?? "").split(/\s;\s/).map((p) => p.trim()).filter(Boolean).flatMap((p) => {
    const i = p.indexOf(" → ");
    return i < 0 ? [] : [{ name: p.slice(0, i).trim(), dec: parseDecision(p.slice(i + 3)) }];
  });
}

export interface ReviewRow { name: string; decision: string; candidate_decisions: string; note: string }
export interface Assignment { alias: string; target: string; source: string; row: string; uncertain: boolean; note: string }
export interface Parsed { assignments: Assignment[]; separate: Array<{ a: string; b: string }>; check: Array<{ a: string; b: string; why: string }>; notInstitution: string[]; split: string[]; canonicals: string[] }

export function parseReview(rows: ReviewRow[]): Parsed {
  const out: Parsed = { assignments: [], separate: [], check: [], notInstitution: [], split: [], canonicals: [] };
  for (const r of rows) {
    const d = parseDecision(r.decision);
    if (d.kind === "not_institution") { out.notInstitution.push(r.name); continue; }
    const canon = d.kind === "same" && d.target ? d.target : r.name;
    if (d.kind === "same" && d.target) out.assignments.push({ alias: r.name, target: d.target, source: "review_top_decided", row: r.name, uncertain: false, note: r.note });
    else if (d.kind === "separate") out.canonicals.push(r.name);
    for (const c of parseCandidateDecisions(r.candidate_decisions)) {
      switch (c.dec.kind) {
        case "same": out.assignments.push({ alias: c.name, target: c.dec.target ?? canon, source: "review_top_decided", row: r.name, uncertain: false, note: r.note }); break;
        case "check": if (c.dec.target) out.assignments.push({ alias: c.name, target: c.dec.target, source: "review_top_decided", row: r.name, uncertain: true, note: r.note }); out.check.push({ a: canon, b: c.name, why: c.dec.hint || c.dec.raw }); break;
        case "separate": out.separate.push({ a: canon, b: c.name }); break;
        case "not_institution": out.notInstitution.push(c.name); break;
        case "split": out.split.push(c.name); break;
      }
    }
  }
  return out;
}

/** "A and B" / "A & B" is two investors only when EVERY part is a name already seen as an investor ("Kohlberg Kravis Roberts & Co." and "Caufield & Byers" stay whole). */
export function splitMultiInvestor(raw: string, known: Set<string>): string[] | null {
  const bare = raw.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
  const parts = bare.split(/\s+(?:and|&)\s+/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const parenOf = /\(([^)]*)\)/.exec(raw)?.[1];
  const keys = parts.map((p) => investorKey(p).exact_key);
  if (keys.every((k) => known.has(k))) return parts;
  // "New Enterprise Associates (NEA) and SR One": the part that carries a parenthesis keeps its main name
  if (parenOf && parts.length === 2) { const first = raw.split(/\s+(?:and|&)\s+/i)[0].replace(/\s*\([^)]*\)\s*$/, "").trim(); const second = parts[1]; if (known.has(investorKey(first).exact_key) && known.has(investorKey(second).exact_key)) return [first, second]; }
  return null;
}

export interface Resolved { alias: string; final: string; sources: string[]; uncertain: boolean; notes: string[] }
export interface Contradiction { kind: "two_canonicals" | "direction" | "cycle"; alias: string; targets: string[]; detail: string }

/** Chains (A → B, B → C) are followed; an alias sent to two different final canonicals is a contradiction and is NOT merged. */
export function resolveAliases(assignments: Assignment[]): { merged: Resolved[]; uncertain: Resolved[]; contradictions: Contradiction[] } {
  const fold = (s: string) => investorKey(s).exact_key;
  const direct = new Map<string, Map<string, Assignment[]>>();
  for (const a of assignments) {
    if (fold(a.alias) === fold(a.target)) continue;
    const m = direct.get(fold(a.alias)) ?? new Map(); const arr = m.get(a.target) ?? []; arr.push(a); m.set(a.target, arr); direct.set(fold(a.alias), m);
  }
  const display = new Map<string, string>(); for (const a of assignments) { display.set(fold(a.alias), a.alias); if (!display.has(fold(a.target))) display.set(fold(a.target), a.target); }
  const contradictions: Contradiction[] = []; const merged: Resolved[] = []; const uncertain: Resolved[] = [];
  const follow = (start: string): { final: string; cycle: boolean } => {
    let cur = start; const seen = new Set<string>([fold(cur)]);
    for (;;) {
      const m = direct.get(fold(cur)); if (!m || m.size !== 1) return { final: cur, cycle: false };
      const next = [...m.keys()][0];
      if (seen.has(fold(next))) return { final: cur, cycle: true };
      seen.add(fold(next)); cur = next;
    }
  };
  for (const [key, targets] of direct) {
    const alias = display.get(key)!; const all = [...targets.values()].flat();
    const finals = new Map<string, { cycle: boolean }>();
    for (const t of targets.keys()) { const f = follow(t); finals.set(fold(f.final), { cycle: f.cycle }); }
    const cyc = [...finals.values()].some((v) => v.cycle);
    if (cyc) { contradictions.push({ kind: "direction", alias, targets: [...targets.keys()], detail: "A → B and B → A (or longer loop): the two names are the same entity but the canonical direction conflicts" }); continue; }
    if (finals.size > 1) { contradictions.push({ kind: "two_canonicals", alias, targets: [...targets.keys()], detail: [...targets].map(([t, as]) => `${t} (${[...new Set(as.map((x) => x.source + ":" + x.row))].join(", ")})`).join(" | ") }); continue; }
    const final = display.get([...finals.keys()][0]) ?? follow([...targets.keys()][0]).final;
    const r: Resolved = { alias, final, sources: [...new Set(all.map((x) => x.source))], uncertain: all.some((x) => x.uncertain), notes: [...new Set(all.map((x) => x.note).filter(Boolean))] };
    (r.uncertain ? uncertain : merged).push(r);
  }
  // an alias that is also the target of its own target from ANOTHER decision (A → B in one source, B → A in another) is a direction conflict
  const byKey = new Map(merged.map((m) => [fold(m.alias), m]));
  for (const m of [...merged]) { const back = byKey.get(fold(m.final)); if (back && fold(back.final) === fold(m.alias)) { merged.splice(merged.indexOf(m), 1); contradictions.push({ kind: "direction", alias: m.alias, targets: [m.final], detail: `${m.alias} → ${m.final} and ${back.alias} → ${back.final}` }); } }
  return { merged, uncertain, contradictions };
}
