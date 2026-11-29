// Pure helpers for Home with Kera. No Supabase import, so vitest runs these in Node.

export type GreetingKey = "greetMorning" | "greetAfternoon" | "greetEvening";

export function greetingKey(hour: number): GreetingKey {
  return hour < 12 ? "greetMorning" : hour < 18 ? "greetAfternoon" : "greetEvening";
}

/** First word of the name, else the part of the email before @ is NOT used: no name, no greeting by name. */
export function firstName(fullName: string | null | undefined): string | null {
  const w = (fullName ?? "").trim().split(/\s+/)[0];
  return w || null;
}

export interface ThesisPrompt { key: "thesisCompanies" | "thesisFunds"; vars: Record<string, string> }

/** Starter questions drawn from what the user looks for. A question needs all of its parts. */
export function thesisPrompts(t: { stages: string[]; sectors: string[]; geographies: string[] } | null): ThesisPrompt[] {
  if (!t) return [];
  const stage = t.stages[0], sector = t.sectors[0], region = t.geographies[0];
  const out: ThesisPrompt[] = [];
  if (stage && sector && region) out.push({ key: "thesisCompanies", vars: { stage, sector, region } });
  if (stage && region) out.push({ key: "thesisFunds", vars: { stage, region } });
  return out;
}

/** Unread first, then newest, at most n. */
export function noticedItems<T extends { read_at: string | null; created_at: string }>(items: T[], n = 3): T[] {
  return [...items]
    .sort((a, b) => Number(!!a.read_at) - Number(!!b.read_at) || b.created_at.localeCompare(a.created_at))
    .slice(0, n);
}
