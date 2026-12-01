import { describe, expect, it } from "vitest";
import { buildDonutSlices, formatShare } from "./donut";

describe("buildDonutSlices", () => {
  it("computes shares that add to 100 and keeps query order within the cap", () => {
    const s = buildDonutSlices(
      [{ c: "A", v: 30 }, { c: "B", v: 70 }],
      "c",
      "v",
    );
    expect(s.map((i) => i.label)).toEqual(["A", "B"]);
    expect(s.map((i) => i.share)).toEqual([30, 70]);
  });
  it("groups the smallest categories into Otros beyond 6", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ c: `C${i}`, v: 10 - i }));
    const s = buildDonutSlices(rows, "c", "v");
    expect(s).toHaveLength(6);
    expect(s[5]).toMatchObject({ label: "Otros", isOthers: true, value: 5 + 4 + 3 + 2 });
    expect(s.slice(0, 5).map((i) => i.label)).toEqual(["C0", "C1", "C2", "C3", "C4"]);
  });
  it("does not group exactly 6 categories", () => {
    const rows = Array.from({ length: 6 }, (_, i) => ({ c: `C${i}`, v: 1 }));
    const s = buildDonutSlices(rows, "c", "v");
    expect(s).toHaveLength(6);
    expect(s.some((i) => i.isOthers)).toBe(false);
  });
  it("drops non-positive and non-numeric values; empty without columns", () => {
    expect(buildDonutSlices([{ c: "A", v: 0 }, { c: "B", v: "x" }], "c", "v")).toEqual([]);
    expect(buildDonutSlices([{ c: "A", v: 1 }], undefined, "v")).toEqual([]);
  });
});

describe("formatShare", () => {
  it("uses es-AR with one decimal", () => {
    expect(formatShare(34.5)).toBe("34,5%");
    expect(formatShare(100)).toBe("100,0%");
    expect(formatShare(0.04)).toBe("0,0%");
  });
});
