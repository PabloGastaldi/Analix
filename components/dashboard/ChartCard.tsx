"use client";

import { useEffect, useRef, useState } from "react";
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
  resolveKpiDisplay,
  kpiValueSize as defaultKpiValueSize,
  toNumber,
  mapEncoding,
  makeAxisFormatters,
  chooseBarOrientation,
  truncateLabel,
  horizontalAxisWidth,
  horizontalChartHeight,
  VERTICAL_Y_AXIS_WIDTH,
  buildDonutSlices,
  formatShare,
  type KpiValueSize,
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

/** Donut slice colors: the 5 chart tokens, then neutral gray for the 6th slice / "Otros". */
const DONUT_COLORS = [...CHART_COLORS, "var(--color-muted-foreground)"];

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
        "@container flex h-full flex-col gap-4 rounded-card border border-border bg-card p-5 shadow-card",
        className,
      )}
    >
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      <div className="flex-1">{children}</div>
    </div>
  );
}

/** Tracks an element's content width; 0 until the first measurement. */
function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * Category bars pick their orientation from the measured card width: columns
 * when every label fits under its bar, horizontal bars (full labels on the Y
 * axis) otherwise — so a phone never shows colliding labels.
 */
function CategoryBarChart({
  data,
  x,
  y,
  valueFormatter,
}: {
  data: Record<string, unknown>[];
  x: string;
  y: string;
  valueFormatter: (value: unknown) => string;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const labels = data.map((row) => String(row[x]));
  const horizontal = chooseBarOrientation(labels, width) === "horizontal";

  return (
    <div ref={ref} className="w-full">
      {horizontal ? (
        <ResponsiveContainer width="100%" height={horizontalChartHeight(data.length)}>
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
            <XAxis type="number" tick={{ fontSize: 12 }} tickFormatter={formatAxisValue} />
            <YAxis
              type="category"
              dataKey={x}
              interval={0}
              width={horizontalAxisWidth(labels)}
              tick={{ fontSize: 12 }}
              tickFormatter={(v) => truncateLabel(String(v))}
            />
            <Tooltip formatter={valueFormatter} />
            <Bar dataKey={y} fill={CHART_COLORS[0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis
              dataKey={x}
              tick={{ fontSize: 12 }}
              interval={0}
              tickFormatter={(v) => truncateLabel(String(v))}
            />
            <YAxis tick={{ fontSize: 12 }} width={VERTICAL_Y_AXIS_WIDTH} tickFormatter={formatAxisValue} />
            <Tooltip formatter={valueFormatter} labelFormatter={(v) => String(v)} />
            <Bar dataKey={y} fill={CHART_COLORS[0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      )}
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
export function ChartCard({
  result,
  kpiValueSize,
}: {
  result: WidgetResult;
  /** Shared KPI value size from the grid; falls back to this card's own length. */
  kpiValueSize?: KpiValueSize;
}) {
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
    const kpi = resolveKpiDisplay(rows, widget.encoding);
    return (
      <CardShell title={widget.title}>
        <KpiCard
          label={widget.title}
          title={widget.title}
          value={kpi.value}
          details={kpi.details}
          valueFormat={kpi.valueFormat}
          valueSize={kpiValueSize ?? defaultKpiValueSize(kpi.text.length, 1)}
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
  const axis = makeAxisFormatters(x ? data.map((row) => row[x]) : []);
  const valueFormatter = tooltipFormatter(encoding.valueFormat);

  if (key === "donut") {
    const slices = buildDonutSlices(rows, x, y);
    if (slices.length === 0) {
      return (
        <CardShell title={widget.title}>
          <MutedState message="No hay suficientes datos para este gráfico" />
        </CardShell>
      );
    }
    const colored = slices.map((slice, index) => ({
      name: slice.label,
      value: slice.value,
      fill: slice.isOthers ? DONUT_COLORS[5] : DONUT_COLORS[index % DONUT_COLORS.length],
    }));
    return (
      <CardShell title={widget.title}>
        <div className="flex flex-col items-center gap-4 @md:flex-row">
          <div className="h-[200px] w-full @md:w-[200px] @md:shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Tooltip formatter={valueFormatter} />
                <Pie
                  data={colored}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={85}
                  isAnimationActive={false}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul role="list" aria-label={`Leyenda de ${widget.title}`} className="flex w-full min-w-0 flex-1 flex-col gap-1.5">
            {slices.map((slice, index) => (
              <li key={`${slice.label}-${index}`} className="flex items-center gap-2 text-xs">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: colored[index].fill }}
                />
                <span className="min-w-0 flex-1 truncate text-foreground" title={slice.label}>
                  {slice.label}
                </span>
                <span className="tabular-nums text-foreground">
                  {formatValue(slice.value, encoding.valueFormat)}
                </span>
                <span className="w-12 text-right tabular-nums text-muted-foreground">
                  {formatShare(slice.share)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </CardShell>
    );
  }

  const categoryBar =
    key === "bar" &&
    !!x &&
    axis.granularity === null &&
    data.length > 0 &&
    data.every((row) => typeof row[x] === "string");
  if (categoryBar && x && y) {
    return (
      <CardShell title={widget.title}>
        <CategoryBarChart data={data} x={x} y={y} valueFormatter={valueFormatter} />
      </CardShell>
    );
  }

  return (
    <CardShell title={widget.title}>
      <ResponsiveContainer width="100%" height={220}>
        {key === "line" ? (
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis dataKey={x} tick={{ fontSize: 12 }} tickFormatter={axis.tick} />
            <YAxis tick={{ fontSize: 12 }} width={68} tickFormatter={formatAxisValue} />
            <Tooltip formatter={valueFormatter} labelFormatter={axis.label} />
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
            <XAxis dataKey={x} tick={{ fontSize: 12 }} interval="preserveEnd" tickFormatter={axis.tick} />
            <YAxis tick={{ fontSize: 12 }} width={68} tickFormatter={formatAxisValue} />
            <Tooltip formatter={valueFormatter} labelFormatter={axis.label} />
            <Bar dataKey={y} fill={CHART_COLORS[0]} isAnimationActive={false} />
          </BarChart>
        ) : (
          <ScatterChart>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis dataKey={x} tick={{ fontSize: 12 }} tickFormatter={axis.tick} />
            <YAxis
              dataKey={y}
              tick={{ fontSize: 12 }}
              width={68}
              tickFormatter={formatAxisValue}
            />
            <Tooltip formatter={valueFormatter} />
            <Scatter data={data} fill={CHART_COLORS[0]} isAnimationActive={false} />
          </ScatterChart>
        )}
      </ResponsiveContainer>
    </CardShell>
  );
}
