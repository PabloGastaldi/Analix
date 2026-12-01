import { describe, expect, it } from "vitest";
import { buildChatSystemPrompt } from "./buildChatSystemPrompt";
import { buildSystemPrompt } from "./buildSystemPrompt";
import { PERCENT_CONTRACT } from "./percentContract";

const payload = { tableName: "t", rowCount: 1, columns: [], comment: "pregunta" };

describe("prompts", () => {
  it("chat prompt states the percent contract (points, no re-scaling)", () => {
    const p = buildChatSystemPrompt(payload, { isReask: false, validationError: undefined });
    expect(p).toContain(PERCENT_CONTRACT);
    expect(PERCENT_CONTRACT).toContain("multiplicado por 100");
  });

  it("plan prompt states the percent contract", () => {
    expect(buildSystemPrompt(payload)).toContain(PERCENT_CONTRACT);
  });

  it("chat prompt asks for a single result covering multi-part questions", () => {
    const p = buildChatSystemPrompt(payload, { isReask: false, validationError: undefined });
    expect(p).toContain("VARIAS partes");
    expect(p).toContain("ROLLUP");
    expect(p).toContain("COALESCE(col, 'Total')");
    expect(p).toContain("num_");
  });
});
