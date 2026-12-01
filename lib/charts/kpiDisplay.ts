import type { Row } from "@/lib/duckdb/query";
import type { WidgetEncoding } from "@/lib/schemas";
import { formatValue } from "./formatValue";
import { mapEncoding } from "./mapEncoding";
import { resolveKpi, type KpiResolved } from "./kpi";

export interface KpiDisplay extends KpiResolved {
  valueFormat: ReturnType<typeof mapEncoding>["valueFormat"];
  /** The formatted value text (e.g. "$2.067.164,83"). */
  text: string;
}

/** Resolve + format a KPI widget's value once, so the grid and the card agree on its length. */
export function resolveKpiDisplay(rows: Row[], encoding: WidgetEncoding | undefined): KpiDisplay {
  const resolved = mapEncoding(rows, encoding);
  const kpi = resolveKpi(rows, resolved.y);
  return { ...kpi, valueFormat: resolved.valueFormat, text: formatValue(kpi.value, resolved.valueFormat) };
}
