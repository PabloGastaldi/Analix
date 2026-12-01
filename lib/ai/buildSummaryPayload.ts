import type {
  DashboardPlan,
  Row,
  SemanticType,
  TableProfile,
  LLMTableProfile,
  WidgetResult,
} from "@/lib/schemas";
import { sanitizeProfileForLLM } from "./sanitizeProfileForLLM";
import { prepareWidgetForSummary, type WidgetFacts } from "./summaryFacts";

export interface SummaryColumn {
  name: string;
  semanticType: SemanticType;
  stats: {
    distinctCount: number;
    nullCount: number;
    min?: number | string;
    max?: number | string;
    mean?: number;
    stddev?: number;
  };
}

export interface SummaryWidget {
  title: string;
  chartType: string;
  /** Aggregated rows for chart widgets only — absent for `table` widgets. Dates are UTC strings. */
  rows?: Row[];
  /** Precomputed facts over ALL result rows (not just the ones in `rows`). */
  facts?: WidgetFacts;
  rowsShown?: number;
  rowsTotal?: number;
  /** true when `rows` does not contain the whole result (rely on `facts` for the full picture). */
  truncated?: boolean;
}

export interface SummaryPayload {
  dataset: {
    tableName: string;
    rowCount: number;
    columns: SummaryColumn[];
  };
  widgets: SummaryWidget[];
}

/**
 * Golden-rule chokepoint for the narrative summary (§Fase 3). Projects the
 * profile, plan, and widget results into a compact metadata payload:
 * - dataset stats sanitized via `sanitizeProfileForLLM` (no `sampleValues`,
 *   `min`/`max` only for numeric/date columns).
 * - per widget: title + chartType, plus the AGGREGATED result rows for chart
 *   widgets (capped, temporal values as UTC strings) plus precomputed facts
 *   over the full result, but NEVER the row-level data of a `table` widget.
 * The model narrates these DuckDB-computed numbers; it never sees raw rows.
 */
export function buildSummaryPayload(
  profile: TableProfile | LLMTableProfile,
  plan: DashboardPlan,
  results: WidgetResult[],
): SummaryPayload {
  const safeProfile = sanitizeProfileForLLM(profile);
  const columns: SummaryColumn[] = safeProfile.columns.map((column) => {
    const { distinctCount, nullCount, min, max, mean, stddev } = column.stats;
    const stats: SummaryColumn["stats"] = { distinctCount, nullCount };
    if (min !== undefined) stats.min = min;
    if (max !== undefined) stats.max = max;
    if (mean !== undefined) stats.mean = mean;
    if (stddev !== undefined) stats.stddev = stddev;
    return { name: column.name, semanticType: column.semanticType, stats };
  });

  const widgets: SummaryWidget[] = plan.widgets.map((widget) => {
    const base: SummaryWidget = {
      title: widget.title,
      chartType: widget.chartType,
    };
    // Table widgets carry row-level data — send the title only.
    if (widget.chartType === "table") return base;
    const result = results.find((r) => r.widget.id === widget.id);
    if (result?.status === "ok") {
      const prepared = prepareWidgetForSummary(widget, result.rows);
      base.rows = prepared.rows;
      base.rowsShown = prepared.rowsShown;
      base.rowsTotal = prepared.rowsTotal;
      base.truncated = prepared.truncated;
      if (prepared.facts) base.facts = prepared.facts;
    }
    return base;
  });

  return {
    dataset: {
      tableName: safeProfile.tableName,
      rowCount: safeProfile.rowCount,
      columns,
    },
    widgets,
  };
}
