import type { Row } from "@/lib/duckdb/query";
import { toNumber } from "./kpi";

/** Max legend entries; beyond this the smallest categories collapse into "Otros". */
export const MAX_DONUT_SLICES = 6;
export const OTHERS_LABEL = "Otros";

export interface DonutSlice {
  label: string;
  value: number;
  /** Percentage points of the total (0-100). */
  share: number;
  isOthers: boolean;
}

/**
 * Presentation-layer slices for a donut: positive values only, shares of the
 * total, and — when there are more than `MAX_DONUT_SLICES` categories — the
 * largest `max - 1` kept and the rest summed into a final "Otros" slice.
 * Within the cap, rows keep the order the query returned.
 */
export function buildDonutSlices(
  rows: Row[],
  x: string | undefined,
  y: string | undefined,
  max: number = MAX_DONUT_SLICES,
): DonutSlice[] {
  if (!x || !y) return [];
  let items = rows
    .map((row) => ({ label: String(row[x] ?? "—"), value: toNumber(row[y]) }))
    .filter((i): i is { label: string; value: number } => i.value != null && i.value > 0)
    .map((i) => ({ ...i, isOthers: false }));

  if (items.length > max) {
    const sorted = [...items].sort((a, b) => b.value - a.value);
    const kept = sorted.slice(0, max - 1);
    const rest = sorted.slice(max - 1).reduce((sum, i) => sum + i.value, 0);
    items = [...kept, { label: OTHERS_LABEL, value: rest, isOthers: true }];
  }

  const total = items.reduce((sum, i) => sum + i.value, 0);
  return items.map((i) => ({
    ...i,
    share: total > 0 ? (i.value / total) * 100 : 0,
  }));
}

/** "34,5%" — es-AR, always one decimal. `share` is already percentage points. */
export function formatShare(share: number): string {
  return `${share.toLocaleString("es-AR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}
