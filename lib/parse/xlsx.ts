import Papa from "papaparse";
import * as XLSX from "xlsx";

export interface XlsxResult {
  csv: string;
  sheetName: string;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Drop binary float noise (1234.5600000000002 → 1234.56). */
const clean = (n: number) => Number(n.toPrecision(15));

/** Elapsed-time formats ([h]:mm:ss) are durations, not dates. */
const ELAPSED_FORMAT = /\[(h+|m+|s+)\]/i;
/** Zero-padded codes (ZIP, document numbers): the padding is part of the value. */
const ZERO_PAD_FORMAT = /^0{2,}$/;

function timeOfDay(fraction: number): string {
  const total = Math.round(fraction * 86400);
  return `${pad(Math.floor(total / 3600) % 24)}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

export interface CellOptions {
  /** Workbook uses the 1904 date system (common in old Mac files). */
  date1904?: boolean;
}

/**
 * Serialize one cell from its underlying value, never from its display text.
 *
 * `sheet_to_csv` emits the formatted text (`cell.w`), so "$1,234.50" or
 * "16/10/2025" reach DuckDB as strings and measures end up typed as VARCHAR.
 * Here numbers are written raw and date-formatted numbers are written as ISO
 * dates computed from the Excel serial (no `Date`, so no timezone shift).
 * Percent-formatted cells are written as percentage points (0.15 → 15), the
 * same contract the charts use (see lib/ai/percentContract.ts).
 */
export function cellToCsvValue(cell: XLSX.CellObject | undefined, options: CellOptions = {}): string {
  if (!cell || cell.v === undefined || cell.v === null) return "";
  switch (cell.t) {
    case "n": {
      const value = cell.v as number;
      const format = typeof cell.z === "string" ? cell.z : "";
      const displayed = typeof cell.w === "string" ? cell.w : String(clean(value));
      if (format && XLSX.SSF.is_date(format)) {
        if (ELAPSED_FORMAT.test(format)) return displayed;
        if (value >= 0 && value < 1) return timeOfDay(value);
        const d = XLSX.SSF.parse_date_code(value, { date1904: Boolean(options.date1904) });
        if (!d || d.d === 0 || d.m === 0) return displayed;
        const date = `${pad(d.y, 4)}-${pad(d.m)}-${pad(d.d)}`;
        const hasTime = d.H !== 0 || d.M !== 0 || Math.floor(d.S) !== 0;
        return hasTime ? `${date} ${pad(d.H)}:${pad(d.M)}:${pad(Math.floor(d.S))}` : date;
      }
      if (ZERO_PAD_FORMAT.test(format)) return displayed;
      if (/%/.test(format.replace(/"[^"]*"/g, ""))) return String(clean(value * 100));
      return String(clean(value));
    }
    case "b":
      return cell.v ? "true" : "false";
    case "e":
    case "z":
      return "";
    case "d":
      return (cell.v as Date).toISOString().slice(0, 10);
    default:
      return String(cell.v);
  }
}

/** Read an XLSX/XLS buffer and convert its first sheet to CSV text. */
export function xlsxToCsv(data: ArrayBuffer): XlsxResult {
  // cellNF keeps the number format in `cell.z`, needed to tell dates from numbers.
  const workbook = XLSX.read(data, { type: "array", cellNF: true });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error("El archivo Excel no tiene hojas.");
  }
  const sheet = workbook.Sheets[sheetName];
  const ref = sheet["!ref"];
  if (!ref) return { csv: "", sheetName };

  const date1904 = Boolean(workbook.Workbook?.WBProps?.date1904);
  const range = XLSX.utils.decode_range(ref);
  const rows: string[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      row.push(cellToCsvValue(sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined, { date1904 }));
    }
    // Skip fully empty rows, as sheet_to_csv's blankrows: false would.
    if (row.some((value) => value !== "")) rows.push(row);
  }
  return { csv: Papa.unparse(rows), sheetName };
}
