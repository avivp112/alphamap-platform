import { supabase } from "./supabase";
import type { ExportSection } from "./profile";

// Data calls behind the Profile page. All of it is the signed-in user's own data (RLS).

export interface ProfileCounts { following: number | null; bench: number | null; notes: number | null; crm: number | null }

async function count(table: string): Promise<number | null> {
  try {
    const { count: n, error } = await supabase.from(table).select("*", { count: "exact", head: true });
    return error ? null : n ?? 0;
  } catch { return null; }
}

/** A figure that cannot be read (a table that does not exist yet, a failed request) is null and not shown. */
export async function fetchProfileCounts(): Promise<ProfileCounts> {
  const [following, bench, notes, crm] = await Promise.all([
    count("watchlist_items"), count("alpha_bench"), count("alpha_notes"), count("crm_companies"),
  ]);
  return { following, bench, notes, crm };
}

const EXPORT_TABLES = ["watchlist_items", "crm_companies", "crm_deal_terms", "alpha_notes", "alpha_note_links", "alpha_bench", "user_mandates"] as const;

export async function fetchExportData(): Promise<{ sections: ExportSection[]; skipped: string[] }> {
  const sections: ExportSection[] = [];
  const skipped: string[] = [];
  await Promise.all(EXPORT_TABLES.map(async (table) => {
    try {
      const { data, error } = await supabase.from(table).select("*").limit(10000);
      if (error) skipped.push(table); else sections.push({ table, rows: data ?? [] });
    } catch { skipped.push(table); }
  }));
  sections.sort((a, b) => a.table.localeCompare(b.table));
  return { sections, skipped: skipped.sort() };
}

export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
