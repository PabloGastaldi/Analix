import type { Row, Widget } from "@/lib/schemas";
import {
  isEpochOrDate,
  resolveKpi,
  toNumber,
  toUtcDateString,
} from "@/lib/charts/kpi";

/**
 * Precomputed, deterministic facts for the narrative summary. They are
 * computed from the FULL widget result (before any row truncation) so the model
 * never has to add, compare or rank numbers itself. Only aggregated values and
 * category labels that already travel in the aggregated rows appear here.
 *
 * Percent fields (`*Pct`) are percentage points (43.17 = 43,17%), matching
 * `lib/ai/percentContract.ts`. Periods are UTC-safe strings ("2025-12").
 */

export interface LabeledValue {
  label: string;
  value: number;
}

export interface PeriodValue {
  period: string;
  value: number;
}

export interface CategoryFacts {
  kind: "category";
  /** Rows skipped because their x/label was null. */
  skippedNullX?: number;
  rowCount: number;
  top: LabeledValue;
  second?: LabeledValue;
  bottom?: LabeledValue;
  /** Additive measures only: sum of all rows and derived shares/ratios. */
  total?: number;
  topSharePct?: number;
  restTotal?: number;
  /** top / second (null when second is 0). */
  topToSecondRatio?: number;
  /** top / sum of every other row (null when the rest is 0). */
  topVsRestRatio?: number;
  topExceedsRestCombined?: boolean;
}

export interface YearTotal {
  year: string;
  total: number;
  /** How many periods of the series fall in this year. */
  periods: number;
}

export interface YearOverYear {
  from: string;
  to: string;
  changePct: number;
  /** false when both years do not cover the same months/days of the year (partial year). */
  comparable: boolean;
}

export interface TimeSeriesFacts {
  kind: "timeSeries";
  /** Rows skipped because their x/period was null. */
  skippedNullX?: number;
  granularity: "year" | "month" | "day";
  periods: number;
  first: PeriodValue;
  last: PeriodValue;
  max: PeriodValue;
  min: PeriodValue;
  total?: number;
  yearTotals?: YearTotal[];
  yoy?: YearOverYear[];
}

export interface KpiFacts {
  kind: "kpi";
  value: number | string | null;
  details: { column: string; text: string }[];
}

export interface MultiSeriesFacts {
  kind: "multiSeries";
  skippedNullX?: number;
  seriesCount: number;
  /** At most MAX_SERIES, in order of first appearance. */
  series: { name: string; facts: TimeSeriesFacts | CategoryFacts }[];
}

export type WidgetFacts = CategoryFacts | TimeSeriesFacts | KpiFacts | MultiSeriesFacts;

export interface WidgetSummaryData {
  facts?: WidgetFacts;
  rows: Row[];
  rowsShown: number;
  rowsTotal: number;
  truncated: boolean;
}

/** Max rows sent for non-temporal widgets. */
export const MAX_WIDGET_ROWS = 12;
/** A temporal series with at most this many points is sent in full. */
export const MAX_SERIES_POINTS = 36;
const MAX_SERIES = 8;

const PERIOD_NAME = /^(anio|año|ano|year)$/i;
/** Measures where summing across rows is meaningless (averages, rates). */
const NON_ADDITIVE_NAME = /(prom|avg|average|media|mean|ticket|ratio|tasa|margen|rate|pct|porc)/i;
/** SQL expressions whose per-group results must not be added up. */
const NON_ADDITIVE_SQL =
  /\b(avg|median|min|max|stddev\w*|var_\w+|variance|mode|quantile\w*|any_value|first|last|mean)\s*\(|count\s*\(\s*distinct\b/i;

/** Rounds to 2 decimals, keeping significant digits for tiny values (|v| < 1). */
function round2(n: number): number {
  if (n !== 0 && Math.abs(n) < 1) return Number(n.toPrecision(4));
  return Math.round(n * 100) / 100;
}

function isNumericCell(value: unknown): boolean {
  return toNumber(value) != null && !isEpochOrDate(value);
}

interface Columns {
  x: string | undefined;
  y: string | undefined;
  series: string | undefined;
}

function resolveColumns(widget: Widget, rows: Row[]): Columns {
  const first = rows[0];
  if (!first) return { x: undefined, y: undefined, series: undefined };
  const keys = Object.keys(first);
  const enc = widget.encoding;
  const has = (k: string | undefined): k is string => k !== undefined && keys.includes(k);
  const anyRow = (k: string, pred: (v: unknown) => boolean) => rows.some((r) => pred(r[k]));

  let y: string | undefined;
  // An explicit y is a measure even when its values look like epoch-ms (>= 1e11).
  if (has(enc?.y) && anyRow(enc.y, (v) => toNumber(v) != null && !(v instanceof Date))) {
    y = enc.y;
  } else {
    // Measures conventionally come last in the SELECT.
    y = [...keys]
      .reverse()
      .find((k) => anyRow(k, isNumericCell) && !(PERIOD_NAME.test(k.trim()) && keys.length > 1));
  }
  const x = has(enc?.x) ? enc.x : keys.find((k) => k !== y);
  const series = has(enc?.series) && enc.series !== x && enc.series !== y ? enc.series : undefined;
  return { x, y, series };
}

type Granularity = "year" | "month" | "day";

/**
 * Normalizes every x value to a period string, or null when x is not temporal.
 * Year granularity is only claimed for an explicit year column or a
 * `date_trunc('year', ...)`; a series of Januaries stays monthly.
 */
function toPeriods(
  values: unknown[],
  column: string,
  sql: string,
): { periods: string[]; granularity: Granularity } | null {
  if (values.length === 0) return null;
  const yearColumn = PERIOD_NAME.test(column.trim());
  const days: string[] = [];
  for (const v of values) {
    let day = toUtcDateString(v);
    if (day === null && typeof v === "string") {
      const month = /^(\d{4})-(\d{2})$/.exec(v);
      if (month && Number(month[2]) >= 1 && Number(month[2]) <= 12) day = `${v}-01`;
    }
    if (day === null && yearColumn) {
      const n = toNumber(v);
      if (n != null && Number.isInteger(n) && n >= 1900 && n <= 2200) day = `${n}-01-01`;
    }
    if (day === null) return null;
    days.push(day);
  }
  const yearTrunc = /date_trunc\s*\(\s*'year'/i.test(sql);
  if ((yearColumn || yearTrunc) && days.every((d) => d.endsWith("-01-01"))) {
    return { periods: days.map((d) => d.slice(0, 4)), granularity: "year" };
  }
  if (days.every((d) => d.endsWith("-01"))) {
    return { periods: days.map((d) => d.slice(0, 7)), granularity: "month" };
  }
  return { periods: days, granularity: "day" };
}

interface Point {
  label: string;
  value: number;
}

function categoryFacts(points: Point[], additive: boolean): CategoryFacts | undefined {
  if (points.length === 0) return undefined;
  const sorted = [...points].sort((a, b) => b.value - a.value);
  const top = sorted[0]!;
  const second = sorted[1];
  const bottom = sorted.length > 1 ? sorted[sorted.length - 1] : undefined;
  const lv = (p: Point): LabeledValue => ({ label: p.label, value: round2(p.value) });

  const facts: CategoryFacts = {
    kind: "category",
    rowCount: points.length,
    top: lv(top),
  };
  if (second) facts.second = lv(second);
  if (bottom) facts.bottom = lv(bottom);
  if (second && top.value > 0 && second.value > 0) {
    facts.topToSecondRatio = round2(top.value / second.value);
  }

  const allNonNegative = points.every((p) => p.value >= 0);
  if (additive && allNonNegative) {
    const total = points.reduce((acc, p) => acc + p.value, 0);
    const rest = total - top.value;
    facts.total = round2(total);
    facts.restTotal = round2(rest);
    if (total > 0) facts.topSharePct = round2((top.value / total) * 100);
    if (points.length > 1) {
      facts.topExceedsRestCombined = top.value > rest;
      if (rest > 0 && top.value > 0) facts.topVsRestRatio = round2(top.value / rest);
    }
  }
  return facts;
}

function timeSeriesFacts(
  periods: string[],
  values: number[],
  granularity: Granularity,
  additive: boolean,
  limited: boolean,
): TimeSeriesFacts | undefined {
  if (periods.length === 0) return undefined;
  const points = periods
    .map((period, i) => ({ period, value: values[i]! }))
    .sort((a, b) => (a.period < b.period ? -1 : a.period > b.period ? 1 : 0));
  const pv = (p: { period: string; value: number }): PeriodValue => ({
    period: p.period,
    value: round2(p.value),
  });
  let max = points[0]!;
  let min = points[0]!;
  for (const p of points) {
    if (p.value > max.value) max = p;
    if (p.value < min.value) min = p;
  }
  const facts: TimeSeriesFacts = {
    kind: "timeSeries",
    granularity,
    periods: points.length,
    first: pv(points[0]!),
    last: pv(points[points.length - 1]!),
    max: pv(max),
    min: pv(min),
  };

  if (additive) {
    if (!limited) facts.total = round2(points.reduce((acc, p) => acc + p.value, 0));
    const byYear = new Map<string, YearTotal & { slots: Set<string> }>();
    for (const p of points) {
      const year = p.period.slice(0, 4);
      const entry = byYear.get(year) ?? { year, total: 0, periods: 0, slots: new Set<string>() };
      entry.total += p.value;
      entry.periods += 1;
      entry.slots.add(p.period.slice(5)); // month-of-year / day-of-year ("" for year granularity)
      byYear.set(year, entry);
    }
    if (byYear.size > 1) {
      const years = [...byYear.values()].sort((a, b) => (a.year < b.year ? -1 : 1));
      facts.yearTotals = years.map((y) => ({ year: y.year, total: round2(y.total), periods: y.periods }));
      const yoy: YearOverYear[] = [];
      for (let i = 1; i < years.length; i++) {
        const prev = years[i - 1]!;
        const cur = years[i]!;
        if (Number(cur.year) - Number(prev.year) !== 1 || prev.total === 0) continue;
        const sameSlots =
          prev.slots.size === cur.slots.size && [...prev.slots].every((s) => cur.slots.has(s));
        yoy.push({
          from: prev.year,
          to: cur.year,
          changePct: round2(((cur.total - prev.total) / Math.abs(prev.total)) * 100),
          comparable: sameSlots,
        });
      }
      if (yoy.length > 0) facts.yoy = yoy;
    }
  }
  return facts;
}

/** The SELECT expression aliased to the y column, when it can be located. */
function yExpression(sql: string, y: string): string | undefined {
  const escaped = y.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const alias = new RegExp(`\\bas\\s+"?${escaped}"?(?=\\s*(,|\\bfrom\\b|$))`, "i").exec(sql);
  if (!alias) return undefined;
  let depth = 0;
  for (let i = alias.index - 1; i >= 0; i--) {
    const ch = sql[i]!;
    if (ch === ")") depth++;
    else if (ch === "(") {
      if (depth === 0) return sql.slice(i + 1, alias.index);
      depth--;
    } else if (ch === "," && depth === 0) return sql.slice(i + 1, alias.index);
    else if (depth === 0 && /^select\s$/i.test(sql.slice(Math.max(0, i - 6), i + 1))) {
      return sql.slice(i + 1, alias.index);
    }
  }
  return sql.slice(0, alias.index);
}

function hasDivision(expr: string): boolean {
  return /\//.test(expr.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""));
}

function isAdditive(widget: Widget, yColumn: string): boolean {
  if (widget.encoding?.valueFormat === "percent") return false;
  if (NON_ADDITIVE_NAME.test(yColumn)) return false;
  const expr = yExpression(widget.sql, yColumn);
  if (expr !== undefined) return !(NON_ADDITIVE_SQL.test(expr) || hasDivision(expr));
  // Alias not found: a coarse check over the whole query.
  return !NON_ADDITIVE_SQL.test(widget.sql);
}

/** A LIMIT / top-N result: totals and shares would only describe the listed rows. */
function isLimited(widget: Widget): boolean {
  return /\blimit\s+\d+/i.test(widget.sql);
}

interface Resolved {
  columns: Columns;
  /** Rows with a non-null x (all rows when x is unresolved). */
  valid: Row[];
  skippedNullX: number;
  temporal: { periods: string[]; granularity: Granularity } | null;
}

function resolve(widget: Widget, rows: Row[]): Resolved {
  const columns = resolveColumns(widget, rows);
  const x = columns.x;
  const valid = x === undefined ? rows : rows.filter((r) => r[x] != null);
  const temporal =
    x !== undefined && (widget.chartType === "line" || widget.chartType === "bar")
      ? toPeriods(
          valid.map((r) => r[x]),
          x,
          widget.sql,
        )
      : null;
  return { columns, valid, skippedNullX: rows.length - valid.length, temporal };
}

function factsForRows(widget: Widget, resolved: Resolved): WidgetFacts | undefined {
  const { columns, temporal, valid } = resolved;
  const { x, y, series } = columns;
  if (x === undefined || y === undefined) return undefined;
  if (widget.chartType === "scatter") return undefined;
  const limited = isLimited(widget);
  const additive = isAdditive(widget, y);

  const numeric = valid
    .map((row, i) => ({ row, i, value: toNumber(row[y]) }))
    .filter((r): r is { row: Row; i: number; value: number } => r.value !== null);

  if (series !== undefined) {
    const groups = new Map<string, typeof numeric>();
    for (const r of numeric) {
      const name = String(r.row[series]);
      groups.set(name, [...(groups.get(name) ?? []), r]);
    }
    const out: MultiSeriesFacts["series"] = [];
    for (const [name, group] of [...groups].slice(0, MAX_SERIES)) {
      const f = temporal
        ? timeSeriesFacts(
            group.map((r) => temporal.periods[r.i]!),
            group.map((r) => r.value),
            temporal.granularity,
            additive,
            limited,
          )
        : categoryFacts(
            group.map((r) => ({ label: formatCategoryLabel(r.row[x]), value: r.value })),
            additive && !limited,
          );
      if (f) out.push({ name, facts: f });
    }
    return out.length > 0 ? { kind: "multiSeries", seriesCount: groups.size, series: out } : undefined;
  }

  if (temporal) {
    return timeSeriesFacts(
      numeric.map((r) => temporal.periods[r.i]!),
      numeric.map((r) => r.value),
      temporal.granularity,
      additive,
      limited,
    );
  }
  return categoryFacts(
    numeric.map((r) => ({ label: formatCategoryLabel(r.row[x]), value: r.value })),
    additive && !limited,
  );
}

/** Temporal KPI labels become UTC periods ("2025-12" for month starts); others keep their label. */
function kpiDetailText(raw: unknown, fallback: string): string {
  const day = isEpochOrDate(raw) ? toUtcDateString(raw) : null;
  if (day === null) return fallback;
  return day.endsWith("-01") ? day.slice(0, 7) : day;
}

function formatCategoryLabel(value: unknown): string {
  return toUtcDateString(value) ?? String(value);
}

/** Row copy where every temporal cell is a UTC string; measure columns are left untouched. */
function sanitizeRow(
  row: Row,
  protectedColumns: Set<string>,
  temporalPeriods?: { column: string; period: string },
): Row {
  const out: Row = {};
  for (const [key, value] of Object.entries(row)) {
    if (temporalPeriods && key === temporalPeriods.column) {
      out[key] = temporalPeriods.period;
    } else if (value instanceof Date) {
      out[key] = toUtcDateString(value) ?? null;
    } else if (!protectedColumns.has(key) && isEpochOrDate(value)) {
      out[key] = toUtcDateString(value);
    } else if (typeof value === "bigint") {
      out[key] = Number(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Builds what the summary model gets for one chart widget: facts over ALL rows,
 * plus a bounded, UTC-safe slice of the aggregated rows. Never called for
 * `table` widgets (their rows are row-level data and are not sent at all).
 */
export function prepareWidgetForSummary(widget: Widget, rows: Row[]): WidgetSummaryData {
  const rowsTotal = rows.length;

  if (widget.chartType === "kpi") {
    const kpi = resolveKpi(rows, widget.encoding?.y);
    const first = rows[0];
    const explicitY = widget.encoding?.y;
    const measure = first
      ? explicitY !== undefined && explicitY in first && toNumber(first[explicitY]) === kpi.value
        ? explicitY
        : Object.keys(first).find((k) => first[k] === kpi.value || toNumber(first[k]) === kpi.value)
      : undefined;
    const value =
      kpi.value === undefined || kpi.value === null
        ? null
        : typeof kpi.value === "number"
          ? round2(kpi.value)
          : String(kpi.value);
    const shown = rows.slice(0, 1).map((r) => sanitizeRow(r, new Set(measure ? [measure] : [])));
    return {
      facts: {
        kind: "kpi",
        value,
        details: kpi.details.map((d) => ({
          column: d.column,
          text: kpiDetailText(first?.[d.column], d.text),
        })),
      },
      rows: shown,
      rowsShown: shown.length,
      rowsTotal,
      truncated: rowsTotal > shown.length,
    };
  }

  const resolved = resolve(widget, rows);
  const facts = factsForRows(widget, resolved);
  if (facts && facts.kind !== "kpi" && resolved.skippedNullX > 0) facts.skippedNullX = resolved.skippedNullX;
  const { columns, temporal, valid } = resolved;
  const protectedColumns = new Set(columns.y ? [columns.y] : []);

  let selected: Row[];
  if (temporal) {
    // A temporal series is sent in full when short; otherwise facts only.
    selected = valid.length <= MAX_SERIES_POINTS ? valid : [];
  } else {
    selected = valid.slice(0, MAX_WIDGET_ROWS);
  }

  const sanitized = selected.map((row, i) =>
    sanitizeRow(
      row,
      protectedColumns,
      temporal && columns.x ? { column: columns.x, period: temporal.periods[i]! } : undefined,
    ),
  );

  return {
    facts,
    rows: sanitized,
    rowsShown: sanitized.length,
    rowsTotal,
    truncated: sanitized.length < rowsTotal,
  };
}
