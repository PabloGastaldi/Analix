import type { LLMColumnProfile, TableProfile, LLMTableProfile } from "@/lib/schemas";
import { sanitizeProfileForLLM } from "./sanitizeProfileForLLM";

/**
 * Metadata-only projection sent to the model (design §1, §7 "golden rule").
 * This is the ONE chokepoint where `TableProfile` fields are chosen for the
 * model payload — never widen this shape to include row-shaped data.
 */
export type PlanPayload = {
  tableName: string;
  rowCount: number;
  columns: PlanPayloadColumn[];
  comment: string;
};

type PlanPayloadColumn = LLMColumnProfile;

/**
 * Projects a `TableProfile` + user comment into the exact metadata shape the
 * model is allowed to see: `tableName`, `rowCount`, per-column
 * `{ name, rawType, semanticType, stats }`, and `comment`. Any extra field on
 * `profile` or its columns (e.g. an accidental `rows`/`data` field) is
 * dropped by construction — this function only reads the documented fields,
 * it never spreads the input object.
 */
export function buildPlanPayload(
  profile: TableProfile | LLMTableProfile,
  comment: string,
): PlanPayload {
  // sanitizeProfileForLLM is the single choke point: no sampleValues, and
  // min/max only for numeric/date columns.
  const safe = sanitizeProfileForLLM(profile);
  return {
    tableName: safe.tableName,
    rowCount: safe.rowCount,
    columns: safe.columns,
    comment,
  };
}
