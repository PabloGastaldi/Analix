import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { cellToCsvValue, xlsxToCsv } from "./xlsx";

function buildWorkbook(): ArrayBuffer {
  const sheet: XLSX.WorkSheet = {
    "!ref": "A1:E3",
    A1: { t: "s", v: "Fecha" },
    B1: { t: "s", v: "Región" },
    C1: { t: "s", v: "Precio unitario" },
    D1: { t: "s", v: "Descuento %" },
    E1: { t: "s", v: "Activo" },
    // 45580 = 2024-10-15 in the 1900 date system.
    A2: { t: "n", v: 45580, z: "dd/mm/yyyy" },
    B2: { t: "s", v: "Centro" },
    C2: { t: "n", v: 1234.5, z: '"$"#,##0.00' },
    D2: { t: "n", v: 5, z: "0" },
    E2: { t: "b", v: true },
    A3: { t: "n", v: 45597.5, z: "dd/mm/yyyy hh:mm" },
    B3: { t: "s", v: "Sur, Norte" },
    C3: { t: "n", v: 1002214.33, z: "#,##0.00" },
  };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Ventas");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["ignored"]]), "Leeme");
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

describe("xlsxToCsv", () => {
  const { csv, sheetName } = xlsxToCsv(buildWorkbook());
  const lines = csv.split(/\r?\n/);

  it("reads the first sheet", () => {
    expect(sheetName).toBe("Ventas");
  });

  it("writes formatted numbers as raw numbers, not display text", () => {
    expect(lines[1]).toContain("1234.5");
    expect(lines[1]).not.toContain("$");
    expect(lines[2]).toContain("1002214.33");
  });

  it("writes date-formatted cells as ISO dates from the serial (timezone-free)", () => {
    expect(lines[1].startsWith("2024-10-15,")).toBe(true);
    expect(lines[2].startsWith("2024-11-01 12:00:00,")).toBe(true);
  });

  it("keeps strings, booleans and blanks", () => {
    expect(lines[0]).toBe("Fecha,Región,Precio unitario,Descuento %,Activo");
    expect(lines[1]).toBe("2024-10-15,Centro,1234.5,5,true");
    expect(lines[2]).toBe('2024-11-01 12:00:00,"Sur, Norte",1002214.33,,');
  });
});

describe("cellToCsvValue edge cases", () => {
  it("honors the 1904 date system", () => {
    expect(cellToCsvValue({ t: "n", v: 45000, z: "dd/mm/yyyy" }, { date1904: true })).toBe("2027-03-16");
    expect(cellToCsvValue({ t: "n", v: 45000, z: "dd/mm/yyyy" })).toBe("2023-03-15");
  });

  it("writes time-only cells as HH:MM:SS, not an invalid date", () => {
    expect(cellToCsvValue({ t: "n", v: 0.5, z: "hh:mm" })).toBe("12:00:00");
    expect(cellToCsvValue({ t: "n", v: 0.75, z: "h:mm:ss" })).toBe("18:00:00");
  });

  it("keeps elapsed durations as displayed", () => {
    expect(cellToCsvValue({ t: "n", v: 1.5, z: "[h]:mm:ss", w: "36:00:00" })).toBe("36:00:00");
  });

  it("writes percent-formatted cells as percentage points", () => {
    expect(cellToCsvValue({ t: "n", v: 0.15, z: "0%" })).toBe("15");
    expect(cellToCsvValue({ t: "n", v: 0.4319, z: "0.00%" })).toBe("43.19");
  });

  it("keeps zero padding for code-like formats", () => {
    expect(cellToCsvValue({ t: "n", v: 1234, z: "00000", w: "01234" })).toBe("01234");
  });

  it("removes binary float noise", () => {
    expect(cellToCsvValue({ t: "n", v: 1234.5600000000002, z: "General" })).toBe("1234.56");
  });
});
