import { describe, expect, it } from "vitest";
import { computePdfSlices, parseCssColor } from "./pdfLayout";

describe("computePdfSlices", () => {
  it("fits a short image on one page at printable width", () => {
    const { contentWidth, slices } = computePdfSlices(1000, 500, 595, 842, 28);
    expect(contentWidth).toBe(539);
    expect(slices).toEqual([{ sy: 0, sh: 500, dh: 500 * (539 / 1000) }]);
  });
  it("paginates a tall image into page-height crops covering all rows", () => {
    const { slices } = computePdfSlices(1000, 5000, 595, 842, 28);
    expect(slices.length).toBeGreaterThan(1);
    expect(slices.reduce((s, x) => s + x.sh, 0)).toBe(5000);
    expect(slices.every((s) => s.dh <= 842 - 56 + 1e-6)).toBe(true);
  });
});

describe("parseCssColor", () => {
  it("parses hex and rgb", () => {
    expect(parseCssColor("#f6f5fc")).toEqual([246, 245, 252]);
    expect(parseCssColor("#fff")).toEqual([255, 255, 255]);
    expect(parseCssColor("rgb(20, 18, 31)")).toEqual([20, 18, 31]);
  });
  it("rejects transparent and unknown", () => {
    expect(parseCssColor("rgba(0, 0, 0, 0)")).toBeNull();
    expect(parseCssColor("oklch(1 0 0)")).toBeNull();
  });
});
