"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  chartComponentFor,
  classifyChartData,
  columnFormat,
  formatValue,
  resolveKpi,
  toNumber,
  mapEncoding,
} from "@/lib/charts";
import type { Row } from "@/lib/duckdb/query";
import type { WidgetResult } from "@/lib/schemas";
import { KpiCard } from "./KpiCard";
import { cn } from "@/lib/utils";

/** `--chart-1..5` cycled by series/category index (design §3 — no hardcoded hex). */
const CHART_COLORS = [
  "var(--color-chart-1)",
  "var(--color-chart-2)",
  "var(--color-chart-3)",
  "var(--color-chart-4)",
  "var(--color-chart-5)",
];

/** Below this, a large number is not epoch-ms (year 1973+). */
const EPOCH_MS_FLOOR = 1e11;

/** Ensure the plotted value column is numeric so line/bar/donut/scatter draw. */
function numericChartData(rows: Row[], y: string | undefined): Row[] {
  if (!y) return rows;
  return rows.map((row) => ({ ...row, [y]: toNumber(row[y]) }));
}

/**
 * Value-axis tick: abbreviate big numbers so they don't overflow the axis
 * gutter. es-AR-correct suffixes with a comma decimal — K = mil, M = millón
 * (covers up to a billón, so 6e9 -> "6000 M", short and unambiguous), B =
 * billón (1e12). Intl's compact notation mixes scales/casing, so we format
 * explicitly.
 */
function formatAxisValue(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return value == null ? "" : String(value);
  }
  const abs = Math.abs(value);
  const scaled = (divisor: number, suffix: string) => {
    const n = value / divisor;
    const digits = Math.abs(n) >= 100 ? 0 : 1;
    return `${n.toFixed(digits).replace(/\.0$/, "").replace(".", ",")}${suffix}`;
  };
  if (abs >= 1e12) return scaled(1e12, " B");
  if (abs >= 1e6) return scaled(1e6, " M");
  if (abs >= 1e3) return scaled(1e3, " K");
  return value.toLocaleString("es-AR", { maximumFractionDigits: 1 });
}

/** Temporal columns arrive as epoch-ms numbers — render them as readable dates. */
function formatAxisTick(value: unknown): string {
  if (typeof value === "number" && value >= EPOCH_MS_FLOOR) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      // UTC: DuckDB dates are UTC-midnight; local time would show the previous day.
      return date.toLocaleDateString("es-AR", {
        day: "2-digit",
        month: "short",
        timeZone: "UTC",
      });
    }
  }
  return value == null ? "" : String(value);
}

function CardShell({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex h-full flex-col gap-4 rounded-card border border-border bg-card p-5 shadow-card",
        className,
      )}
    >
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      <div className="flex-1">{children}</div>
    </div>
  );
}

/** Quiet muted state — never an error banner (widget-rendering spec). */
function MutedState({ message }: { message: string }) {
  return (
    <div className="flex h-full min-h-32 items-center justify-center text-sm text-muted-foreground">
      {message}
    </div>
  );
}

/** Recharts' tooltip `Formatter` widens `value` to `ValueType | undefined`; `formatValue` already treats non-numeric input as `"—"`. */
function tooltipFormatter(valueFormat: ReturnType<typeof mapEncoding>["valueFormat"]) {
  return (value: unknown) => formatValue(value, valueFormat);
}

/**
 * Card shell + chart body for one widget (design §4). Picks the Recharts
 * component via `chartComponentFor`, uses `classifyChartData` to decide
 * renderable vs. empty, and renders a quiet "unavailable" state for widgets
 * the SQL executor gave up on — never an error banner or crash.
 */
export function ChartCard({ result }: { result: WidgetResult }) {
  if (result.status === "pending") {
    return (
      <CardShell title={result.widget.title}>
        <MutedState message="Calculando…" />
      </CardShell>
    );
  }

  if (result.status === "unavailable") {
    return (
      <CardShell title={result.widget.title}>
        <MutedState message="No disponible" />
      </CardShell>
    );
  }

  if (result.status === "empty") {
    return (
      <CardShell title={result.widget.title}>
        <MutedState message="Sin datos" />
      </CardShell>
    );
  }

  const { widget, rows } = result;
  const key = chartComponentFor(widget.chartType);
  const encoding = mapEncoding(rows, widget.encoding);

  // A KPI always shows its single value (or "—") — it is never gated behind the
  // multi-point "insufficient data" check, which is meant for real charts.
  if (key === "kpi") {
    const kpi = resolveKpi(rows, encoding.y);
    return (
      <CardShell title={widget.title}>
        <KpiCard
          label={widget.title}
          value={kpi.value}
          details={kpi.details}
          valueFormat={encoding.valueFormat}
        />
      </CardShell>
    );
  }

  const classification = classifyChartData(rows, widget.chartType, widget.encoding);
  if (classification === "empty") {
    return (
      <CardShell title={widget.title}>
        <MutedState message="No hay suficientes datos para este gráfico" />
      </CardShell>
    );
  }

  if (key === "table") {
    const columns = Object.keys(rows[0] ?? {});
    return (
      <CardShell title={widget.title}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column} className="pb-2 pr-4 font-medium text-muted-foreground">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index} className="border-t border-border">
                  {columns.map((column) => {
                    const formatted = formatValue(
                      row[column],
                      columnFormat(column, encoding.valueFormat),
                    );
                    return (
                      <td key={column} className="py-1.5 pr-4 tabular-nums">
                        {formatted === "—" && typeof row[column] !== "number"
                          ? String(row[column] ?? "—")
                          : formatted}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardShell>
    );
  }

  const { x, y } = encoding;
  const data = numericChartData(rows, y);

  return (
    <CardShell title={widget.title}>
      <ResponsiveContainer width="100%" height={220}>
        {key === "line" ? (
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis dataKey={x} tick={{ fontSize: 12 }} tickFormatter={formatAxisTick} />
            <YAxis tick={{ fontSize: 12 }} width={68} tickFormatter={formatAxisValue} />
            <Tooltip
              formatter={tooltipFormatter(encoding.valueFormat)}
              labelFormatter={formatAxisTick}
            />
            <Line
              type="monotone"
              dataKey={y}
              stroke={CHART_COLORS[0]}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        ) : key === "bar" || key === "histogram" ? (
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis dataKey={x} tick={{ fontSize: 12 }} tickFormatter={formatAxisTick} />
            <YAxis tick={{ fontSize: 12 }} width={68} tickFormatter={formatAxisValue} />
            <Tooltip
              formatter={tooltipFormatter(encoding.valueFormat)}
              labelFormatter={formatAxisTick}
            />
            <Bar dataKey={y} fill={CHART_COLORS[0]} isAnimationActive={false} />
          </BarChart>
        ) : key === "donut" ? (
          <PieChart>
            <Tooltip formatter={tooltipFormatter(encoding.valueFormat)} />
            <Pie
              data={data.map((row, index) => ({
                ...row,
                fill: CHART_COLORS[index % CHART_COLORS.length],
              }))}
              dataKey={y ?? ""}
              nameKey={x}
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={85}
              isAnimationActive={false}
            />
          </PieChart>
        ) : (
          <ScatterChart>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis dataKey={x} tick={{ fontSize: 12 }} tickFormatter={formatAxisTick} />
            <YAxis
              dataKey={y}
              tick={{ fontSize: 12 }}
              width={68}
              tickFormatter={formatAxisValue}
            />
            <Tooltip formatter={tooltipFormatter(encoding.valueFormat)} />
            <Scatter data={data} fill={CHART_COLORS[0]} isAnimationActive={false} />
          </ScatterChart>
        )}
      </ResponsiveContainer>
    </CardShell>
  );
}
