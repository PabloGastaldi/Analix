"use client";

import { Component, type ReactNode } from "react";
import type { WidgetResult } from "@/lib/schemas";
import { kpiColumns, kpiValueSize, resolveKpiDisplay, type KpiValueSize } from "@/lib/charts";
import { cn } from "@/lib/utils";
import { ChartCard } from "./ChartCard";

/**
 * Per-tile error boundary (widget-rendering spec "Grid-Level Fault
 * Isolation"): if one widget's render throws (e.g. a malformed-encoding edge
 * case not caught by `classifyChartData`), only that tile degrades — the
 * rest of the grid renders unaffected.
 */
class WidgetTileBoundary extends Component<
  { title: string; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { title: string; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full min-h-32 flex-col gap-2 rounded-card border border-border bg-card p-5 shadow-card">
          <h3 className="text-sm font-medium text-foreground">{this.props.title}</h3>
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            No disponible
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function isKpi(result: WidgetResult): boolean {
  // Group by declared type, not status: a pending KPI must stay in its KPI row.
  return result.widget.chartType === "kpi";
}

type Group = { kind: "kpi" | "chart"; items: WidgetResult[] };

/** Consecutive widgets of the same kind share one grid so each kind fills its rows. */
function groupResults(results: WidgetResult[]): Group[] {
  const groups: Group[] = [];
  for (const result of results) {
    const kind = isKpi(result) ? "kpi" : "chart";
    const last = groups[groups.length - 1];
    if (last && last.kind === kind) last.items.push(result);
    else groups.push({ kind, items: [result] });
  }
  return groups;
}

// Static class names so Tailwind can see them. Phones stay single-column.
const KPI_GRID_CLASS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 md:grid-cols-2",
  3: "grid-cols-1 md:grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-1 md:grid-cols-2 lg:grid-cols-4",
};

function Tile({ result, kpiValueSize, className }: { result: WidgetResult; kpiValueSize?: KpiValueSize; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col", className)}>
      <WidgetTileBoundary title={result.widget.title}>
        <ChartCard result={result} kpiValueSize={kpiValueSize} />
      </WidgetTileBoundary>
    </div>
  );
}

/**
 * Maps `widgetResults` -> `ChartCard` tiles (design §4). KPI runs fill their
 * row evenly (1-4 per row, equal shares) and share one value size; chart runs
 * use two columns on wide screens, with a lone last card spanning the row.
 */
export function WidgetGrid({ widgetResults }: { widgetResults: WidgetResult[] }) {
  if (widgetResults.length === 0) return null;

  const groups = groupResults(widgetResults);
  const kpiGroups = groups.filter((g) => g.kind === "kpi");
  const maxKpiLength = Math.max(
    0,
    ...kpiGroups.flatMap((g) =>
      g.items.map((r) => (r.status === "ok" ? resolveKpiDisplay(r.rows, r.widget.encoding).text.length : 0)),
    ),
  );
  const maxPerRow = Math.max(1, ...kpiGroups.map((g) => kpiColumns(g.items.length)));
  const kpiSize = kpiValueSize(maxKpiLength, maxPerRow);

  return (
    <div className="flex flex-col gap-4">
      {groups.map((group, index) => {
        if (group.kind === "kpi") {
          const cols = kpiColumns(group.items.length);
          return (
            <div key={index} className={cn("grid gap-4", KPI_GRID_CLASS[cols])}>
              {group.items.map((result) => (
                <Tile key={result.widget.id} result={result} kpiValueSize={kpiSize} />
              ))}
            </div>
          );
        }
        const orphan = group.items.length % 2 === 1;
        return (
          <div key={index} className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {group.items.map((result, i) => (
              <Tile
                key={result.widget.id}
                result={result}
                className={orphan && i === group.items.length - 1 ? "md:col-span-2" : undefined}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}
