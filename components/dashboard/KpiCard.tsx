import { formatValue, isSameLabel, type KpiValueSize } from "@/lib/charts";
import type { ValueFormat } from "@/lib/schemas";
import { cn } from "@/lib/utils";

/**
 * Single-value KPI display (design §4, widget-rendering spec "Single-value
 * result on a KPI widget"). Not a Recharts component — `chartComponentFor`
 * returns `"kpi"` for this case (design §3), handled directly by `ChartCard`.
 *
 * `null`/missing -> `formatValue` already renders `"—"`, never blank or
 * `NaN`. `delta` is optional (no `delta` field exists on `Widget`/
 * `WidgetEncoding` yet) — when provided, its sign drives
 * `--positive`/`--negative` coloring.
 */
export function KpiCard({
  label,
  value,
  valueFormat,
  delta,
  details,
  title,
  valueSize = "text-3xl",
}: {
  label: string;
  /** Title of the surrounding card; the sublabel is hidden when it repeats it. */
  title?: string;
  /** Shared type size for all KPIs in the grid (see `kpiValueSize`). */
  valueSize?: KpiValueSize;
  value: unknown;
  valueFormat: ValueFormat | undefined;
  delta?: number;
  /** Dimension/label columns of the result row (e.g. mes: mayo 2025). */
  details?: { column: string; text: string }[];
}) {
  const showDelta = typeof delta === "number" && Number.isFinite(delta);

  const formatted = formatValue(value, valueFormat);
  const showLabel = !isSameLabel(label, title);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {showLabel ? (
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
      ) : null}
      {/* Size comes from the grid so every KPI matches; `break-all` is only the
          safety net for a value that still overflows its card. */}
      <span
        title={formatted}
        className={cn(
          "break-all font-sans font-semibold leading-tight tabular-nums text-foreground",
          valueSize,
        )}
      >
        {formatted}
      </span>
      {details && details.length > 0 ? (
        <span className="text-sm text-muted-foreground">
          {details.map((d) => `${d.column.replace(/_/g, " ")}: ${d.text}`).join(" · ")}
        </span>
      ) : null}
      {showDelta ? (
        <span
          className={cn(
            "text-sm font-medium tabular-nums",
            delta >= 0 ? "text-positive" : "text-negative",
          )}
        >
          {delta >= 0 ? "+" : ""}
          {formatValue(delta, valueFormat)}
        </span>
      ) : null}
    </div>
  );
}
