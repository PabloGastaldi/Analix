import { describe, expect, it } from "vitest";
import { detectGranularity, formatDayTick, formatMonthTick, makeAxisFormatters } from "./axisTicks";

const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);

describe("axis ticks (UTC only)", () => {
  it("formats month strings and first-of-month epoch-ms as 'feb 24'", () => {
    expect(formatMonthTick("2024-02")).toBe("feb 24");
    expect(formatMonthTick(utc(2025, 5, 1))).toBe("may 25");
    expect(formatMonthTick(utc(2025, 12, 1))).toBe("dic 25");
  });
  it("is not shifted by the local time zone (UTC midnight at a month start)", () => {
    // Local getters in a zone behind UTC would show the previous month.
    expect(formatMonthTick(utc(2024, 3, 1))).toBe("mar 24");
    expect(formatDayTick(utc(2024, 3, 1))).toBe("1 mar");
  });
  it("detects granularity", () => {
    expect(detectGranularity(["2024-01", "2024-02"])).toBe("month");
    expect(detectGranularity([utc(2024, 1, 1), utc(2024, 2, 1)])).toBe("month");
    expect(detectGranularity([utc(2024, 1, 1), utc(2024, 1, 2)])).toBe("day");
    expect(detectGranularity(["Ana", "Luis"])).toBeNull();
    expect(detectGranularity([])).toBeNull();
  });
  it("builds tick/label formatters from the series", () => {
    const m = makeAxisFormatters(["2024-02", "2024-03"]);
    expect(m.tick("2024-02")).toBe("feb 24");
    expect(m.label("2024-02")).toBe("febrero 2024");
    const d = makeAxisFormatters([utc(2024, 2, 10), utc(2024, 2, 11)]);
    expect(d.tick(utc(2024, 2, 10))).toBe("10 feb");
    expect(makeAxisFormatters(["Ana"]).tick("Ana")).toBe("Ana");
  });
});
