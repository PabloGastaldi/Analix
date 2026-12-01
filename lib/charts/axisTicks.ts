import { toUtcDateString } from "./kpi";

const SHORT_MONTHS = [
  "ene", "feb", "mar", "abr", "may", "jun",
  "jul", "ago", "sep", "oct", "nov", "dic",
];
const LONG_MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

export type TemporalGranularity = "month" | "day" | null;

/** "yyyy-mm-dd" for a temporal cell (UTC only), also accepting "yyyy-mm" month strings. */
function toIsoDay(value: unknown): string | null {
  if (typeof value === "string") {
    const month = /^(\d{4})-(\d{2})$/.exec(value);
    if (month && Number(month[2]) >= 1 && Number(month[2]) <= 12) return `${value}-01`;
  }
  return toUtcDateString(value);
}

/** `month` when every value is a month (or a 1st-of-month date), `day` for other dates, null otherwise. */
export function detectGranularity(values: unknown[]): TemporalGranularity {
  const present = values.filter((v) => v != null);
  if (present.length === 0) return null;
  const days = present.map(toIsoDay);
  if (days.some((d) => d === null)) return null;
  const monthly = present.every((v, i) => {
    if (typeof v === "string" && /^\d{4}-\d{2}$/.test(v)) return true;
    return (days[i] as string).endsWith("-01");
  });
  return monthly ? "month" : "day";
}

/** "feb 24" (short Spanish month + 2-digit year), UTC. null when not a date. */
export function formatMonthTick(value: unknown): string | null {
  const day = toIsoDay(value);
  if (!day) return null;
  const [year, month] = day.split("-");
  return `${SHORT_MONTHS[Number(month) - 1]} ${year.slice(2)}`;
}

/** "1 feb" (day + short Spanish month), UTC. null when not a date. */
export function formatDayTick(value: unknown): string | null {
  const day = toIsoDay(value);
  if (!day) return null;
  const [, month, d] = day.split("-");
  return `${Number(d)} ${SHORT_MONTHS[Number(month) - 1]}`;
}

/** "febrero 2024" / "1 feb 2024" for tooltips. */
function formatFullLabel(value: unknown, granularity: TemporalGranularity): string | null {
  const day = toIsoDay(value);
  if (!day) return null;
  const [year, month, d] = day.split("-");
  return granularity === "month"
    ? `${LONG_MONTHS[Number(month) - 1]} ${year}`
    : `${Number(d)} ${SHORT_MONTHS[Number(month) - 1]} ${year}`;
}

export interface AxisFormatters {
  granularity: TemporalGranularity;
  tick: (value: unknown) => string;
  label: (value: unknown) => string;
}

/** Tick/tooltip formatters chosen from the actual x values of a series. */
export function makeAxisFormatters(values: unknown[]): AxisFormatters {
  const granularity = detectGranularity(values);
  const plain = (v: unknown) => (v == null ? "" : String(v));
  if (!granularity) return { granularity, tick: plain, label: plain };
  return {
    granularity,
    tick: (v) => (granularity === "month" ? formatMonthTick(v) : formatDayTick(v)) ?? plain(v),
    label: (v) => formatFullLabel(v, granularity) ?? plain(v),
  };
}
