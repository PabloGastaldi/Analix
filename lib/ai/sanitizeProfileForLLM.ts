import type {
  ColumnProfile,
  LLMColumnProfile,
  LLMColumnStats,
  LLMTableProfile,
  RawType,
  TableProfile,
} from "@/lib/schemas";

/**
 * SINGLE choke point for any profile/schema data that leaves the browser
 * (client -> API routes -> LLM). Every payload builder goes through it.
 *
 * Rules (golden rule: no cell values reach the model):
 * - `sampleValues` is dropped entirely (they are real cells).
 * - `min` / `max` are kept ONLY for numeric and date columns. For string,
 *   boolean and mixed columns they are real cell values (names, emails...).
 * - Everything else (names, types, counts, null/distinct counts, numeric
 *   mean/stddev) is kept.
 *
 * The function reads documented fields only and never spreads its input, so
 * any extra field on the profile is dropped by construction.
 */

const RANGE_SAFE_RAW_TYPES: ReadonlySet<RawType> = new Set<RawType>(["number", "date"]);

export function sanitizeColumnForLLM(column: ColumnProfile | LLMColumnProfile): LLMColumnProfile {
  const { stats } = column;
  const safe: LLMColumnStats = {
    count: stats.count,
    nullCount: stats.nullCount,
    distinctCount: stats.distinctCount,
  };
  if (RANGE_SAFE_RAW_TYPES.has(column.rawType)) {
    if (stats.min !== undefined) safe.min = stats.min;
    if (stats.max !== undefined) safe.max = stats.max;
  }
  if (stats.mean !== undefined) safe.mean = stats.mean;
  if (stats.stddev !== undefined) safe.stddev = stats.stddev;

  return {
    name: column.name,
    rawType: column.rawType,
    semanticType: column.semanticType,
    stats: safe,
  };
}

export function sanitizeProfileForLLM(profile: TableProfile | LLMTableProfile): LLMTableProfile {
  return {
    tableName: profile.tableName,
    rowCount: profile.rowCount,
    columns: profile.columns.map(sanitizeColumnForLLM),
  };
}
