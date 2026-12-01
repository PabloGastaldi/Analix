import type { ValueFormat } from "@/lib/schemas";

/**
 * Formats a chart/KPI value for display (design §3). `tabular-nums`-safe:
 * always plain ASCII digits, no locale surprises beyond thousands grouping.
 * null / undefined / NaN / non-numeric -> "—" (never blank, never "NaN").
 */
export function formatValue(
  value: unknown,
  valueFormat: ValueFormat | undefined,
): string {
  if (value === null || value === undefined) return "—";
  const num = typeof value === "number" ? value : Number(value);
  if (typeof value !== "number" || !Number.isFinite(num)) return "—";

  switch (valueFormat) {
    case "currency":
      return `$${num.toLocaleString("es-AR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    case "percent":
      // PERCENT CONTRACT (see lib/ai/percentContract.ts): the SQL already
      // returns percentage points (43.17 = 43,17%), so we must NOT scale by
      // 100 here — doing so rendered "4.316,99%" for an already-×100 query.
      return `${num.toLocaleString("es-AR", {
        maximumFractionDigits: 2,
      })}%`;
    case "number":
    default:
      return num.toLocaleString("es-AR", { maximumFractionDigits: 2 });
  }
}
