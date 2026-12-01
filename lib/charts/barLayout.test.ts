import { describe, expect, it } from "vitest";
import {
  chooseBarOrientation,
  horizontalAxisWidth,
  horizontalChartHeight,
  truncateLabel,
} from "./barLayout";

describe("chooseBarOrientation", () => {
  it("keeps few short categories vertical", () => {
    expect(chooseBarOrientation(["Ana", "Luis", "Eva"])).toBe("vertical");
    expect(chooseBarOrientation(["a", "b", "c", "d", "e"])).toBe("vertical");
  });
  it("goes horizontal above 5 categories", () => {
    expect(chooseBarOrientation(["a", "b", "c", "d", "e", "f"])).toBe("horizontal");
  });
  it("keeps a few medium labels vertical (they fit under their columns)", () => {
    expect(chooseBarOrientation(["Computación", "Oficina", "Audio", "Accesorios"])).toBe("vertical");
    expect(chooseBarOrientation(["Ana", "Notebook Pro 15"])).toBe("vertical");
  });
  it("uses the measured chart width when known", () => {
    const regions = ["Centro", "Sur", "Cuyo", "Norte", "Patagonia"];
    const categories = ["Computación", "Oficina", "Audio", "Accesorios"];
    // Half-width desktop card (~700px): fits.
    expect(chooseBarOrientation(regions, 700)).toBe("vertical");
    expect(chooseBarOrientation(categories, 700)).toBe("vertical");
    // Phone card (~290px): labels would collide.
    expect(chooseBarOrientation(regions, 290)).toBe("horizontal");
    expect(chooseBarOrientation(categories, 290)).toBe("horizontal");
    // Short labels still fit on a phone.
    expect(chooseBarOrientation(["Q1", "Q2", "Q3", "Q4"], 290)).toBe("vertical");
  });
  it("goes horizontal when labels exceed the width budget", () => {
    expect(chooseBarOrientation(["Silla ergonóm", "Notebook Pro1", "Impresora 3D!", "Auriculares X", "Parlante BT X"])).toBe("horizontal");
    expect(chooseBarOrientation(["Una categoría con un nombre larguísimo de más de sesenta letras"])).toBe("horizontal");
  });
});

describe("horizontal sizing", () => {
  it("grows with rows within a clamp", () => {
    expect(horizontalChartHeight(8)).toBe(8 * 28 + 32);
    expect(horizontalChartHeight(1)).toBe(140);
    expect(horizontalChartHeight(500)).toBe(560);
  });
  it("derives axis width from the longest label, clamped", () => {
    expect(horizontalAxisWidth(["a"])).toBe(56);
    expect(horizontalAxisWidth(["x".repeat(15)])).toBeGreaterThan(56);
    // Labels are truncated to 30 chars, so the widest axis fits a full truncated label.
    expect(horizontalAxisWidth(["x".repeat(200)])).toBe(211);
    expect(horizontalAxisWidth(["x".repeat(200)])).toBeLessThanOrEqual(220);
  });
  it("truncates with an ellipsis", () => {
    expect(truncateLabel("short")).toBe("short");
    expect(truncateLabel("abcdefghij", 5)).toBe("abcd…");
  });
});
