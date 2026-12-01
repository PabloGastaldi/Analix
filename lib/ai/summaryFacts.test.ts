import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Widget } from "@/lib/schemas";
import { prepareWidgetForSummary, MAX_SERIES_POINTS } from "./summaryFacts";

// Exercise a zone behind UTC: DuckDB UTC-midnight dates must not shift.
beforeAll(() => {
  process.env.TZ = "America/Argentina/Buenos_Aires";
});
afterEach(() => vi.restoreAllMocks());

const bar = (extra: Partial<Widget> = {}): Widget => ({
  id: "w",
  title: "t",
  chartType: "bar",
  sql: "",
  encoding: { x: "region", y: "ventas" },
  ...extra,
});

describe("category facts", () => {
  it("Centro does NOT exceed the sum of the other regions", () => {
    const rows = [
      { region: "Centro", ventas: 1002214.33 },
      { region: "Norte", ventas: 400000 },
      { region: "Sur", ventas: 300000 },
      { region: "Este", ventas: 200000 },
      { region: "Oeste", ventas: 164950.5 },
    ];
    const { facts } = prepareWidgetForSummary(bar(), rows);
    expect(facts?.kind).toBe("category");
    if (facts?.kind !== "category") return;
    expect(facts.top).toEqual({ label: "Centro", value: 1002214.33 });
    expect(facts.second?.label).toBe("Norte");
    expect(facts.restTotal).toBe(1064950.5);
    expect(facts.topExceedsRestCombined).toBe(false);
    expect(facts.topVsRestRatio).toBeLessThan(1);
    expect(facts.total).toBe(2067164.83);
    expect(facts.topSharePct).toBe(48.48);
    expect(facts.bottom?.label).toBe("Oeste");
  });

  it("Notebook is 2.27x the runner-up (more than double, not almost double)", () => {
    const rows = [
      { producto: "Mouse", ventas: 390000 },
      { producto: "Notebook", ventas: 886044.49 },
      { producto: "Monitor", ventas: 100000 },
    ];
    const { facts } = prepareWidgetForSummary(
      bar({ encoding: { x: "producto", y: "ventas" } }),
      rows,
    );
    if (facts?.kind !== "category") throw new Error("expected category facts");
    expect(facts.top.label).toBe("Notebook");
    expect(facts.topToSecondRatio).toBe(2.27);
  });

  it("skips totals/shares for non-additive measures (percent)", () => {
    const rows = [
      { region: "A", margen: 40 },
      { region: "B", margen: 20 },
    ];
    const { facts } = prepareWidgetForSummary(
      bar({ encoding: { x: "region", y: "margen", valueFormat: "percent" } }),
      rows,
    );
    if (facts?.kind !== "category") throw new Error("expected category facts");
    expect(facts.top.value).toBe(40);
    expect(facts.total).toBeUndefined();
    expect(facts.topSharePct).toBeUndefined();
  });

  it("flags truncation but computes facts over all rows", () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ region: `r${i}`, ventas: i + 1 }));
    const data = prepareWidgetForSummary(bar(), rows);
    expect(data.rowsShown).toBe(12);
    expect(data.rowsTotal).toBe(30);
    expect(data.truncated).toBe(true);
    if (data.facts?.kind !== "category") throw new Error("expected category facts");
    expect(data.facts.top.label).toBe("r29");
    expect(data.facts.rowCount).toBe(30);
  });
});

const line: Widget = {
  id: "l",
  title: "Ventas por mes",
  chartType: "line",
  sql: "",
  encoding: { x: "mes", y: "ventas" },
};

/** 24 months 2024-01..2025-12 as UTC-midnight epoch-ms (what DuckDB-WASM returns). */
function monthlyRows() {
  return Array.from({ length: 24 }, (_, i) => {
    const year = 2024 + Math.floor(i / 12);
    const month = i % 12;
    let ventas = 50000 + i * 1000;
    if (year === 2024 && month === 9) ventas = 102499.8; // 2024 peak: October
    if (year === 2025 && month === 11) ventas = 152953.5; // series max: 2025-12
    return { mes: Date.UTC(year, month, 1), ventas };
  });
}

describe("time series facts", () => {
  it("finds the max in the second year, as UTC period strings", () => {
    const data = prepareWidgetForSummary(line, monthlyRows());
    if (data.facts?.kind !== "timeSeries") throw new Error("expected timeSeries facts");
    expect(data.facts.granularity).toBe("month");
    expect(data.facts.periods).toBe(24);
    expect(data.facts.max).toEqual({ period: "2025-12", value: 152953.5 });
    expect(data.facts.first.period).toBe("2024-01");
    expect(data.facts.last.period).toBe("2025-12");
    expect(data.facts.yearTotals?.map((y) => y.year)).toEqual(["2024", "2025"]);
    expect(data.facts.yoy?.[0]).toMatchObject({ from: "2024", to: "2025", comparable: true });
    expect(data.facts.yoy![0]!.changePct).toBeGreaterThan(0);
  });

  it("sends all 24 points with UTC period labels (no epoch numbers)", () => {
    const data = prepareWidgetForSummary(line, monthlyRows());
    expect(data.truncated).toBe(false);
    expect(data.rowsShown).toBe(24);
    expect(data.rows[9]).toEqual({ mes: "2024-10", ventas: 102499.8 });
  });

  it("2024-10-01T00:00Z stays 2024-10 even in America/Argentina/Buenos_Aires", () => {
    const epoch = Date.UTC(2024, 9, 1);
    // Sanity: in this zone local-time getters WOULD say Sept 30 (when TZ took effect).
    const local = new Date(epoch);
    if (local.getDate() === 30) expect(local.getMonth()).toBe(8);
    const data = prepareWidgetForSummary(line, [
      { mes: epoch, ventas: 1 },
      { mes: Date.UTC(2024, 10, 1), ventas: 2 },
    ]);
    expect(data.rows[0]!.mes).toBe("2024-10");
    if (data.facts?.kind !== "timeSeries") throw new Error("expected timeSeries facts");
    expect(data.facts.first.period).toBe("2024-10");
  });

  it("never touches local-time Date APIs (zone-independent by construction)", () => {
    const boom = () => {
      throw new Error("local-time API used");
    };
    for (const m of ["getFullYear", "getMonth", "getDate", "getDay", "getHours", "toLocaleDateString", "toLocaleString", "toString"] as const) {
      vi.spyOn(Date.prototype, m).mockImplementation(boom);
    }
    const data = prepareWidgetForSummary(line, [
      { mes: new Date(Date.UTC(2024, 9, 1)), ventas: 1 },
      { mes: Date.UTC(2024, 10, 1), ventas: 2 },
    ]);
    expect(data.rows.map((r) => r.mes)).toEqual(["2024-10", "2024-11"]);
  });

  it("sends facts only when the series is longer than the point cap", () => {
    const rows = Array.from({ length: MAX_SERIES_POINTS + 4 }, (_, i) => ({
      mes: Date.UTC(2022, i, 1),
      ventas: i,
    }));
    const data = prepareWidgetForSummary(line, rows);
    expect(data.rows).toEqual([]);
    expect(data.truncated).toBe(true);
    expect(data.rowsTotal).toBe(rows.length);
    expect(data.facts?.kind).toBe("timeSeries");
  });

  it("marks partial years as not comparable", () => {
    const rows = [
      ...Array.from({ length: 12 }, (_, i) => ({ mes: Date.UTC(2024, i, 1), ventas: 10 })),
      ...Array.from({ length: 6 }, (_, i) => ({ mes: Date.UTC(2025, i, 1), ventas: 10 })),
    ];
    const { facts } = prepareWidgetForSummary(line, rows);
    if (facts?.kind !== "timeSeries") throw new Error("expected timeSeries facts");
    expect(facts.yoy?.[0]?.comparable).toBe(false);
  });
});

describe("kpi facts", () => {
  it("keeps the value and a UTC-safe label", () => {
    const kpi: Widget = { id: "k", title: "Mejor mes", chartType: "kpi", sql: "", encoding: { y: "ventas" } };
    const data = prepareWidgetForSummary(kpi, [{ mes: Date.UTC(2025, 11, 1), ventas: 152953.5 }]);
    expect(data.facts).toEqual({
      kind: "kpi",
      value: 152953.5,
      details: [{ column: "mes", text: "2025-12" }],
    });
    expect(data.rows[0]).toEqual({ mes: "2025-12-01", ventas: 152953.5 });
  });
});

describe("column resolution and edge cases", () => {
  it("honors enc.y when the first row is null (S1)", () => {
    const rows = [
      { region: "A", unidades: 1, ventas: null },
      { region: "B", unidades: 2, ventas: 500 },
      { region: "C", unidades: 3, ventas: 300 },
    ];
    const { facts } = prepareWidgetForSummary(bar(), rows);
    if (facts?.kind !== "category") throw new Error("expected category");
    expect(facts.top).toEqual({ label: "B", value: 500 });
  });

  it("trusts an explicit y >= 1e11 as a measure, never as a date (S9)", () => {
    const rows = [
      { region: "A", ventas: 3e11 },
      { region: "B", ventas: 1e11 },
    ];
    const data = prepareWidgetForSummary(bar(), rows);
    if (data.facts?.kind !== "category") throw new Error("expected category");
    expect(data.facts.top.value).toBe(3e11);
    expect(data.rows[0]).toEqual({ region: "A", ventas: 3e11 });
    const kpi: Widget = { id: "k", title: "k", chartType: "kpi", sql: "", encoding: { y: "ventas" } };
    const k = prepareWidgetForSummary(kpi, [{ ventas: 3e11 }]);
    expect(k.facts).toMatchObject({ kind: "kpi", value: 3e11 });
    expect(k.rows[0]).toEqual({ ventas: 3e11 });
  });

  it("treats AVG/MAX/division/COUNT DISTINCT as non-additive (S4)", () => {
    const rows = [
      { region: "A", ventas: 10 },
      { region: "B", ventas: 5 },
    ];
    for (const sql of [
      'SELECT region, AVG(monto) AS ventas FROM t GROUP BY region',
      'SELECT region, MAX(monto) AS "ventas" FROM t GROUP BY region',
      "SELECT region, SUM(a) / SUM(b) AS ventas FROM t GROUP BY region",
      "SELECT region, COUNT(DISTINCT cliente) AS ventas FROM t GROUP BY region",
    ]) {
      const { facts } = prepareWidgetForSummary(bar({ sql }), rows);
      if (facts?.kind !== "category") throw new Error("expected category");
      expect(facts.total).toBeUndefined();
      expect(facts.topExceedsRestCombined).toBeUndefined();
      expect(facts.top.value).toBe(10);
    }
    const ok = prepareWidgetForSummary(
      bar({ sql: "SELECT region, SUM(monto) AS ventas FROM t GROUP BY region" }),
      rows,
    ).facts;
    if (ok?.kind !== "category") throw new Error("expected category");
    expect(ok.total).toBe(15);
  });

  it("drops totals/shares for LIMIT-ed results (S5)", () => {
    const rows = [
      { region: "A", ventas: 10 },
      { region: "B", ventas: 5 },
    ];
    const { facts } = prepareWidgetForSummary(
      bar({ sql: "SELECT region, SUM(m) AS ventas FROM t GROUP BY 1 ORDER BY 2 DESC LIMIT 5" }),
      rows,
    );
    if (facts?.kind !== "category") throw new Error("expected category");
    expect(facts.total).toBeUndefined();
    expect(facts.topSharePct).toBeUndefined();
    expect(facts.topExceedsRestCombined).toBeUndefined();
    expect(facts.top.label).toBe("A");
  });

  it("emits no facts for scatter (S6)", () => {
    const data = prepareWidgetForSummary(
      { id: "s", title: "s", chartType: "scatter", sql: "", encoding: { x: "a", y: "b" } },
      [
        { a: 1, b: 2 },
        { a: 2, b: 3 },
      ],
    );
    expect(data.facts).toBeUndefined();
  });

  it("yoy is not comparable for different months of the year (S7)", () => {
    const rows = [
      ...Array.from({ length: 6 }, (_, i) => ({ mes: Date.UTC(2024, i, 1), ventas: 10 })),
      ...Array.from({ length: 6 }, (_, i) => ({ mes: Date.UTC(2025, 6 + i, 1), ventas: 10 })),
    ];
    const { facts } = prepareWidgetForSummary(line, rows);
    if (facts?.kind !== "timeSeries") throw new Error("expected timeSeries");
    expect(facts.yoy?.[0]?.comparable).toBe(false);
  });

  it("does not call a series of Januaries yearly (S7)", () => {
    const rows = [2023, 2024, 2025].map((y) => ({ mes: Date.UTC(y, 0, 1), ventas: y }));
    const { facts } = prepareWidgetForSummary(line, rows);
    if (facts?.kind !== "timeSeries") throw new Error("expected timeSeries");
    expect(facts.granularity).toBe("month");
    const yearly = prepareWidgetForSummary(
      { ...line, sql: "SELECT date_trunc('year', f) AS mes, SUM(v) AS ventas FROM t GROUP BY 1" },
      rows,
    ).facts;
    if (yearly?.kind !== "timeSeries") throw new Error("expected timeSeries");
    expect(yearly.granularity).toBe("year");
    expect(yearly.max.period).toBe("2025");
  });

  it("skips null x rows, reports them and never emits a null label (S8)", () => {
    const rows = [
      { mes: null, ventas: 999 },
      { mes: Date.UTC(2024, 0, 1), ventas: 1 },
      { mes: Date.UTC(2024, 1, 1), ventas: 2 },
    ];
    const ts = prepareWidgetForSummary(line, rows);
    if (ts.facts?.kind !== "timeSeries") throw new Error("expected timeSeries");
    expect(ts.facts.skippedNullX).toBe(1);
    expect(ts.facts.max.value).toBe(2);
    const cat = prepareWidgetForSummary(bar(), [
      { region: null, ventas: 999 },
      { region: "A", ventas: 1 },
    ]);
    expect(JSON.stringify(cat)).not.toContain("null");
    if (cat.facts?.kind !== "category") throw new Error("expected category");
    expect(cat.facts.skippedNullX).toBe(1);
  });

  it("keeps significant digits for tiny values and omits ratios with non-positive operands (N3, N4)", () => {
    const { facts } = prepareWidgetForSummary(bar({ encoding: { x: "region", y: "ventas", valueFormat: "number" } }), [
      { region: "A", ventas: 0.00123456 },
      { region: "B", ventas: 0.5 },
    ]);
    if (facts?.kind !== "category") throw new Error("expected category");
    expect(facts.bottom?.value).toBe(0.001235);
    const neg = prepareWidgetForSummary(bar(), [
      { region: "A", ventas: 5 },
      { region: "B", ventas: -2 },
    ]).facts;
    if (neg?.kind !== "category") throw new Error("expected category");
    expect(neg.topToSecondRatio).toBeUndefined();
  });
});
