// Pure helpers for the Profile page. No Supabase import, so vitest runs these in Node.

export function initialsOf(name: string | null | undefined, email: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (n) {
    const parts = n.split(/\s+/);
    return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  const e = (email ?? "").trim();
  return e ? e.slice(0, 2).toUpperCase() : "?";
}

/** "Partner · Northlight · Israel": only the parts that are set. */
export function profileLine(parts: Array<string | null | undefined>): string {
  return parts.map((p) => (p ?? "").trim()).filter(Boolean).join(" · ");
}

/** Trim, collapse spaces, cap. Empty becomes null so the field is cleared rather than stored blank. */
export function cleanField(raw: string, max = 120): string | null {
  const v = raw.replace(/\s+/g, " ").trim().slice(0, max);
  return v || null;
}

export const MIN_PASSWORD = 8;
export type PasswordProblem = "short" | "mismatch" | null;

export function checkPassword(password: string, confirm: string): PasswordProblem {
  if (password.length < MIN_PASSWORD) return "short";
  if (password !== confirm) return "mismatch";
  return null;
}

export interface ExportSection { table: string; rows: unknown[] }

/** The data export: one JSON file with a section per table, and the tables that could not be read. */
export function buildExport(sections: ExportSection[], skipped: string[], now: Date): string {
  const body: Record<string, unknown> = { exported_at: now.toISOString(), skipped };
  for (const s of sections) body[s.table] = s.rows;
  return JSON.stringify(body, null, 2);
}

export const exportFileName = (now: Date): string => `alphamap-export-${now.toISOString().slice(0, 10)}.json`;
