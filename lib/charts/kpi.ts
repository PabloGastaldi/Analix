import type { Row } from "@/lib/duckdb/query";

/** Below this, a large number is not epoch-ms (year 1973+). */
const EPOCH_MS_FLOOR = 1e11;

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** Coerce a cell to a number (DuckDB may return bigint / numeric strings); null otherwise. */
export function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed !== "" && Number.isFinite(Number(trimmed))) return Number(trimmed);
  }
  return null;
}

/**
 * Temporal cell -> "yyyy-mm-dd" using UTC only (Date, epoch-ms or ISO-like
 * string); null when the value is not a date. DuckDB dates are UTC-midnight,
 * so local-time getters would shift them a day (and a month at month starts)
 * in zones behind UTC such as America/Argentina/Buenos_Aires.
 */
export function toUtcDateString(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === "number" && value >= EPOCH_MS_FLOOR) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
  }
  if (typeof value === "string") {
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(value);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  return null;
}

/** True when `value` is a temporal cell (Date or epoch-ms) that `toUtcDateString` converts. */
export function isEpochOrDate(value: unknown): boolean {
  return value instanceof Date || isEpochDate(value);
}

/** Readable label for a dimension value: "2025-05" -> "mayo 2025", dates -> dd/mm/yyyy. */
export function formatLabelValue(value: unknown): string {
  // DuckDB dates are UTC-midnight: format from the ISO string, never from
  // local-time getters, or Buenos Aires shows the previous day.
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? String(value)
      : formatLabelValue(value.toISOString().slice(0, 10));
  }
  if (typeof value === "number" && value >= EPOCH_MS_FLOOR) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? String(value)
      : formatLabelValue(date.toISOString().slice(0, 10));
  }
  const text = String(value);
  const month = /^(\d{4})-(\d{2})$/.exec(text);
  if (month && Number(month[2]) >= 1 && Number(month[2]) <= 12) {
    return `${MONTHS[Number(month[2]) - 1]} ${month[1]}`;
  }
  const day = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(text);
  if (day) return `${day[3]}/${day[2]}/${day[1]}`;
  return text;
}

export interface KpiResolved {
  value: unknown;
  /** Non-measure columns of the row (e.g. `mes: mayo 2025`), shown beside the value. */
  details: { column: string; text: string }[];
}

/**
 * Picks the KPI value (resolved `y`, else first numeric, else first non-null)
 * and collects the row's remaining dimension/label columns so a result such as
 * `{ mes: "2025-05", facturacion: 130665.54 }` keeps its "mes".
 */
const PERIOD_COLUMN = /^(anio|año|ano|year|mes|month|trimestre|quarter|semana|week)$/i;

function isPeriodColumn(column: string, value: unknown): boolean {
  return PERIOD_COLUMN.test(column.trim()) && toNumber(value) != null;
}

function isEpochDate(value: unknown): boolean {
  return typeof value === "number" && value >= EPOCH_MS_FLOOR;
}

export function resolveKpi(rows: Row[], y: string | undefined): KpiResolved {
  const row = rows[0];
  if (!row) return { value: undefined, details: [] };

  const keys = Object.keys(row);
  const isMeasure = (k: string) =>
    toNumber(row[k]) != null && !isEpochDate(row[k]) && !isPeriodColumn(k, row[k]);

  let valueColumn: string | undefined;
  if (y && keys.includes(y) && toNumber(row[y]) != null) {
    valueColumn = y;
  } else {
    // Measures conventionally come last (dimensions first in SELECT).
    valueColumn = [...keys].reverse().find(isMeasure);
  }
  let value: unknown = valueColumn !== undefined ? toNumber(row[valueColumn]) : undefined;
  if (valueColumn === undefined) {
    valueColumn = keys.find((k) => row[k] != null && row[k] !== "");
    value = valueColumn !== undefined ? row[valueColumn] : undefined;
  }

  const details = keys
    .filter((k) => {
      if (k === valueColumn) return false;
      const v = row[k];
      if (v == null || (typeof v === "string" && v.trim() === "")) return false;
      return toNumber(v) == null || isEpochDate(v) || isPeriodColumn(k, v);
    })
    .map((k) => ({ column: k, text: formatLabelValue(row[k]) }));

  return { value, details };
}

/** Case/whitespace-insensitive text equality, used to hide a sublabel that repeats the card title. */
export function isSameLabel(a: string | undefined, b: string | undefined): boolean {
  const norm = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return norm(a) !== "" && norm(a) === norm(b);
}

export type KpiValueSize = "text-3xl" | "text-2xl" | "text-xl" | "text-lg";

/**
 * One shared type size for every KPI card. Driven by the longest formatted
 * value so a long number shrinks all KPIs equally, while values that fit are
 * never shrunk on their own. `perRow` (cards per row) tightens the thresholds
 * because each card gets a narrower share of the row.
 */
export function kpiValueSize(maxLength: number, perRow: number): KpiValueSize {
  const tight = perRow >= 3 ? 2 : 0;
  if (maxLength <= 12 - tight) return "text-3xl";
  if (maxLength <= 15 - tight) return "text-2xl";
  if (maxLength <= 19 - tight) return "text-xl";
  return "text-lg";
}

/** Number of KPI cards per row for `count` consecutive KPI widgets (1-4, balanced across rows). */
export function kpiColumns(count: number): number {
  if (count <= 4) return Math.max(1, count);
  const rows = Math.ceil(count / 4);
  return Math.ceil(count / rows);
}
