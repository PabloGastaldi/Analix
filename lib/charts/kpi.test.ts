import { describe, expect, it } from "vitest";
import { formatLabelValue, isSameLabel, kpiColumns, kpiValueSize, resolveKpi } from "./kpi";

describe("resolveKpi", () => {
  it("keeps the dimension next to the measure", () => {
    const r = resolveKpi([{ mes: "2025-05", facturacion: 130665.54 }], "facturacion");
    expect(r.value).toBe(130665.54);
    expect(r.details).toEqual([{ column: "mes", text: "mayo 2025" }]);
  });

  it("falls back to the first numeric column when y is missing", () => {
    const r = resolveKpi([{ mes: "2025-05", total: 10 }], undefined);
    expect(r.value).toBe(10);
    expect(r.details).toHaveLength(1);
  });

  it("has no details for a scalar result", () => {
    expect(resolveKpi([{ total: 5 }], "total").details).toEqual([]);
  });

  it("handles empty rows", () => {
    expect(resolveKpi([], "x")).toEqual({ value: undefined, details: [] });
  });
});

describe("formatLabelValue", () => {
  it("formats months and ISO dates readably", () => {
    expect(formatLabelValue("2025-05")).toBe("mayo 2025");
    expect(formatLabelValue("2025-05-03")).toBe("03/05/2025");
    expect(formatLabelValue("Norte")).toBe("Norte");
  });
});

describe("resolveKpi period columns", () => {
  it("treats a numeric year as a detail, with and without y", () => {
    const row = [{ anio: 2025, total: 130665 }];
    for (const y of [undefined, "total"]) {
      const r = resolveKpi(row, y);
      expect(r.value).toBe(130665);
      expect(r.details).toEqual([{ column: "anio", text: "2025" }]);
    }
  });

  it("skips empty-string labels", () => {
    expect(resolveKpi([{ sucursal: " ", total: 1 }], undefined).details).toEqual([]);
  });
});

describe("timezone-safe dates", () => {
  it("renders UTC-midnight epoch dates without shifting the day", () => {
    const prev = process.env.TZ;
    process.env.TZ = "America/Argentina/Buenos_Aires";
    try {
      expect(formatLabelValue(Date.UTC(2025, 4, 1))).toBe("01/05/2025");
      expect(formatLabelValue(new Date(Date.UTC(2025, 4, 1)))).toBe("01/05/2025");
    } finally {
      process.env.TZ = prev;
    }
  });
});

describe("KPI presentation helpers", () => {
  it("isSameLabel ignores case and whitespace", () => {
    expect(isSameLabel("Total de Ventas", "  total  de ventas ")).toBe(true);
    expect(isSameLabel("Total", "Total mensual")).toBe(false);
    expect(isSameLabel("", "")).toBe(false);
  });
  it("kpiValueSize shrinks only when the longest value needs it", () => {
    expect(kpiValueSize(9, 1)).toBe("text-3xl");
    expect(kpiValueSize(13, 1)).toBe("text-2xl");
    expect(kpiValueSize(13, 4)).toBe("text-2xl");
    expect(kpiValueSize(12, 4)).toBe("text-2xl");
    expect(kpiValueSize(20, 1)).toBe("text-lg");
  });
  it("kpiColumns fills rows evenly", () => {
    expect([1, 2, 3, 4].map(kpiColumns)).toEqual([1, 2, 3, 4]);
    expect(kpiColumns(5)).toBe(3);
    expect(kpiColumns(8)).toBe(4);
  });
});
