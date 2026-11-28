/**
 * lib/funds/tiers.ts — the build-order tier of an institution (rule read back from Aviv's queue_prioritized.csv, 2026-11-28; verified against his 402 rows).
 *   1_full_now            rounds_24m >= 4, or rounds_24m >= 3 with rounds_12m >= 3
 *   2_full_next           rounds_24m 2–3
 *   3_full_later_inactive rounds_24m 0–1
 * Only institutions with 5+ rounds are in the queue. minimal_only (CVC, corporates, PE/growth, sovereign, banks, accelerators), check_identity and exclude
 * are decided by type, not by activity; Y Combinator is the one accelerator with a full profile (tier 1).
 */
export type Tier = "1_full_now" | "2_full_next" | "3_full_later_inactive";
export const tierOf = (rounds24: number, rounds12: number): Tier =>
  rounds24 >= 4 || (rounds24 >= 3 && rounds12 >= 3) ? "1_full_now" : rounds24 >= 2 ? "2_full_next" : "3_full_later_inactive";
export const QUEUE_MIN_ROUNDS = 5;
