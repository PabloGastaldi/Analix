import { describe, expect, it } from "vitest";
import type { DashboardPlan, TableProfile, WidgetResult } from "@/lib/schemas";
import type { CandidateKey } from "@/lib/joins/rankCandidates";
import { sanitizeProfileForLLM } from "./sanitizeProfileForLLM";
import { buildPlanPayload } from "./buildPlanPayload";
import { buildJoinsPayload } from "./buildJoinsPayload";
import { buildSummaryPayload } from "./buildSummaryPayload";
import { buildSystemPrompt } from "./buildSystemPrompt";
import { buildChatSystemPrompt } from "./buildChatSystemPrompt";
import { buildJoinsSystemPrompt } from "./buildJoinsSystemPrompt";
import { buildSummarySystemPrompt } from "./buildSummarySystemPrompt";

const SECRET = "SECRET_CELL_VALUE_123";

const profile: TableProfile = {
  tableName: "dataset",
  rowCount: 50,
  columns: [
    {
      name: "customer",
      rawType: "string",
      semanticType: "categorical_high",
      stats: {
        count: 50,
        nullCount: 1,
        distinctCount: 40,
        min: `${SECRET}_min`,
        max: `${SECRET}_max`,
        sampleValues: [SECRET, "other"],
      },
    },
    {
      name: "active",
      rawType: "boolean",
      semanticType: "boolean",
      stats: { count: 50, nullCount: 0, distinctCount: 2, min: "false", max: "true", sampleValues: ["true"] },
    },
    {
      name: "amount",
      rawType: "number",
      semanticType: "measure_continuous",
      stats: {
        count: 50,
        nullCount: 0,
        distinctCount: 48,
        min: "10",
        max: "999",
        mean: 245.5,
        stddev: 88.2,
        sampleValues: [10, 999],
      },
    },
    {
      name: "created_at",
      rawType: "date",
      semanticType: "temporal",
      stats: {
        count: 50,
        nullCount: 0,
        distinctCount: 30,
        min: "2024-01-01",
        max: "2024-12-31",
        sampleValues: ["2024-01-01"],
      },
    },
  ],
};

const candidate: CandidateKey = {
  leftTable: "dataset",
  leftColumn: "customer",
  rightTable: "other",
  rightColumn: "customer",
  overlap: 0.9,
  cardinality: "many-to-one",
  estimated: false,
  distinctLeft: 40,
  distinctRight: 40,
  shared: 36,
  coverageLeftToRight: 0.9,
  coverageRightToLeft: 0.9,
} as CandidateKey;

const plan: DashboardPlan = {
  title: "t",
  widgets: [{ id: "w1", title: "Amount by day", chartType: "bar", sql: "SELECT 1" }],
};
const results: WidgetResult[] = [
  { widget: plan.widgets[0]!, status: "ok", rows: [{ total: 5 }], sql: "SELECT 1" },
];

describe("sanitizeProfileForLLM", () => {
  it("drops sampleValues and string/boolean min/max, keeps numeric and date ranges", () => {
    const safe = sanitizeProfileForLLM(profile);
    const [customer, active, amount, createdAt] = safe.columns;

    expect(customer!.stats).toEqual({ count: 50, nullCount: 1, distinctCount: 40 });
    expect(active!.stats).toEqual({ count: 50, nullCount: 0, distinctCount: 2 });
    expect(amount!.stats).toEqual({
      count: 50,
      nullCount: 0,
      distinctCount: 48,
      min: "10",
      max: "999",
      mean: 245.5,
      stddev: 88.2,
    });
    expect(createdAt!.stats.min).toBe("2024-01-01");
    expect(createdAt!.stats.max).toBe("2024-12-31");
    expect(JSON.stringify(safe)).not.toContain("sampleValues");
    expect(JSON.stringify(safe)).not.toContain(SECRET);
  });

  it("does not mutate the input profile (client keeps sampleValues locally)", () => {
    sanitizeProfileForLLM(profile);
    expect(profile.columns[0]!.stats.sampleValues).toContain(SECRET);
  });

  it("is idempotent", () => {
    const once = sanitizeProfileForLLM(profile);
    expect(sanitizeProfileForLLM(once)).toEqual(once);
  });
});

describe("no cell values reach any model payload or prompt", () => {
  it("plan payload + system prompt", () => {
    const payload = buildPlanPayload(profile, "sales by customer");
    expect(JSON.stringify(payload)).not.toContain(SECRET);
    expect(buildSystemPrompt(payload)).not.toContain(SECRET);
    expect(buildSystemPrompt(payload)).not.toContain("sampleValues");
    expect(buildSystemPrompt(payload)).toContain("min=10, max=999");
    expect(buildSystemPrompt(payload)).toContain("min=2024-01-01");
  });

  it("chat system prompt", () => {
    const payload = buildPlanPayload(profile, "top customer?");
    const prompt = buildChatSystemPrompt(payload, { isReask: false, validationError: undefined });
    expect(prompt).not.toContain(SECRET);
    expect(prompt).not.toContain("sampleValues");
    expect(prompt).toContain('"min":"10"');
    expect(prompt).toContain('"min":"2024-01-01"');
  });

  it("joins payload + system prompt", () => {
    const payload = buildJoinsPayload([profile, { ...profile, tableName: "other" }], [candidate], "");
    expect(JSON.stringify(payload)).not.toContain(SECRET);
    expect(JSON.stringify(payload)).not.toContain("sampleValues");
    expect(buildJoinsSystemPrompt(payload)).not.toContain(SECRET);
    expect(payload.tables[0]!.columns[2]!.stats.min).toBe("10");
  });

  it("summary payload + system prompt", () => {
    const payload = buildSummaryPayload(profile, plan, results);
    expect(JSON.stringify(payload)).not.toContain(SECRET);
    expect(buildSummarySystemPrompt(payload, { isReask: false, validationError: undefined })).not.toContain(SECRET);
    expect(payload.dataset.columns[2]!.stats.min).toBe("10");
    expect(payload.dataset.columns[3]!.stats.max).toBe("2024-12-31");
  });
});
