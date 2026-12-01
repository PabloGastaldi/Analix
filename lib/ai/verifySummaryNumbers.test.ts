import { describe, expect, it } from "vitest";
import type { SummaryPayload } from "./buildSummaryPayload";
import { collectPayloadNumbers, verifySummaryNumbers } from "./verifySummaryNumbers";

const payload: SummaryPayload = {
  dataset: { tableName: "ventas", rowCount: 1500, columns: [] },
  widgets: [
    {
      title: "Ventas por región",
      chartType: "bar",
      rows: [
        { region: "Centro", ventas: 1002214.33 },
        { region: "Norte", ventas: 400000 },
      ],
      facts: {
        kind: "category",
        rowCount: 2,
        top: { label: "Centro", value: 1002214.33 },
        total: 1402214.33,
        topSharePct: 71.48,
        topToSecondRatio: 2.51,
      },
    },
    {
      title: "Mes",
      chartType: "line",
      rows: [{ mes: "2025-12", ventas: 152953.5 }],
    },
  ],
};

const summary = (...pairs: [string, string][]) => ({
  insights: pairs.map(([text, highlight]) => ({ text, highlight })),
});

describe("verifySummaryNumbers", () => {
  it("collects numbers from rows, facts and period labels", () => {
    const nums = collectPayloadNumbers(payload);
    expect(nums).toContain(1002214.33);
    expect(nums).toContain(71.48);
    expect(nums).toContain(2025);
    expect(nums).toContain(1500);
  });

  it("keeps insights with es-AR formatted numbers present in the payload", () => {
    const result = verifySummaryNumbers(
      summary(["Centro vendió $1.002.214,33, un 71,48% del total.", "$1.002.214,33"]),
      payload,
    );
    expect(result.dropped).toBe(0);
    expect(result.summary?.insights[0]?.text).toBe("Centro vendió $1.002.214,33, un 71,48% del total.");
  });

  it("keeps en-US formatted numbers and normalizes them to es-AR", () => {
    const result = verifySummaryNumbers(
      summary(["Centro vendió $1,002,214.33, un 71.5% del total.", "$1,002,214.33"]),
      payload,
    );
    expect(result.dropped).toBe(0);
    const insight = result.summary!.insights[0]!;
    expect(insight.text).toBe("Centro vendió $1.002.214,33, un 71,5% del total.");
    expect(insight.highlight).toBe("$1.002.214,33");
    expect(insight.text).toContain(insight.highlight);
  });

  it("drops an insight with an invented number and keeps the rest", () => {
    const result = verifySummaryNumbers(
      summary(
        ["Centro vendió $1.002.214,33.", "$1.002.214,33"],
        ["Las otras regiones suman $1.064.950,50.", "$1.064.950,50"],
      ),
      payload,
    );
    expect(result.dropped).toBe(1);
    expect(result.summary?.insights).toHaveLength(1);
  });

  it("returns null summary when every insight is dropped", () => {
    const result = verifySummaryNumbers(summary(["Crecimiento de 99,9%.", "99,9%"]), payload);
    expect(result.summary).toBeNull();
    expect(result.dropped).toBe(1);
  });

  it("accepts rounded and million-suffixed figures, ignores small counts and years in payload", () => {
    const result = verifySummaryNumbers(
      summary(
        ["En diciembre de 2025 se vendieron $152.954 en las 2 regiones.", "$152.954"],
        ["Centro suma 1,0 millones.", "1,0 millones"],
      ),
      payload,
    );
    expect(result.dropped).toBe(0);
  });

  it("rejects years that are not in the payload", () => {
    const result = verifySummaryNumbers(summary(["En 2031 todo cambia.", "2031"]), payload);
    expect(result.summary).toBeNull();
  });

  const negPayload: SummaryPayload = {
    dataset: { tableName: "t", rowCount: 10, columns: [] },
    widgets: [
      {
        title: "Saldo",
        chartType: "line",
        facts: {
          kind: "timeSeries",
          granularity: "year",
          periods: 2,
          first: { period: "2024", value: -5.2 },
          last: { period: "2025", value: 100 },
          max: { period: "2025", value: 100 },
          min: { period: "2024", value: -5.2 },
          yoy: [{ from: "2024", to: "2025", changePct: -12.34, comparable: true }],
        },
      },
    ],
  };

  it("verifies negative payload values regardless of how the sign is written", () => {
    const result = verifySummaryNumbers(
      summary(
        ["Cayó 12,34% interanual.", "12,34%"],
        ["Cayó -12,34% interanual.", "-12,34%"],
        ["El saldo fue -$5,2 en 2024.", "-$5,2"],
      ),
      negPayload,
    );
    expect(result.dropped).toBe(0);
  });

  it("rejects values that only match within a full unit (44% for 43.17)", () => {
    const p: SummaryPayload = {
      dataset: { tableName: "t", rowCount: 10, columns: [] },
      widgets: [{ title: "x", chartType: "bar", rows: [{ a: "A", pct: 43.17 }] }],
    };
    expect(verifySummaryNumbers(summary(["Pesa 44%.", "44%"]), p).summary).toBeNull();
    expect(verifySummaryNumbers(summary(["Pesa 43%.", "43%"]), p).summary).not.toBeNull(); // rounding
    expect(verifySummaryNumbers(summary(["Pesa 43,2%.", "43,2%"]), p).summary).not.toBeNull(); // rounding
    expect(verifySummaryNumbers(summary(["Pesa 43,1%.", "43,1%"]), p).summary).not.toBeNull(); // truncation
    expect(verifySummaryNumbers(summary(["Pesa 43,3%.", "43,3%"]), p).summary).toBeNull();
  });

  it("does not exempt small integers used as ratios or percent points", () => {
    for (const text of [
      "Subió 25 puntos porcentuales.",
      "Unas 30 veces más.",
      "Es 20 x el promedio.",
      "Creció 15 por ciento.",
      "Creció 15 pp.",
    ]) {
      expect(verifySummaryNumbers(summary([text, text.slice(0, 5)]), payload).summary).toBeNull();
    }
    // Plain counts / dates stay exempt.
    expect(
      verifySummaryNumbers(summary(["El 3 de marzo hubo 5 regiones activas.", "5 regiones"]), payload)
        .summary,
    ).not.toBeNull();
  });

  it("does not verify a highlight fragment of an already verified text", () => {
    const result = verifySummaryNumbers(
      summary(["Centro vendió $1.002.214,33.", "1.002"]),
      payload,
    );
    expect(result.dropped).toBe(0);
    expect(result.summary!.insights[0]!.text).toContain(result.summary!.insights[0]!.highlight);
  });

  it("keeps the highlight inside the text after en-US normalization of a fragment", () => {
    const result = verifySummaryNumbers(
      summary(["Centro vendió $1,002,214.33.", "1,002"]),
      payload,
    );
    const insight = result.summary!.insights[0]!;
    expect(insight.text).toContain(insight.highlight);
    expect(insight.highlight).toBe("1.002.214,33");
  });
});
