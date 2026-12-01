import type { ValueFormat } from "@/lib/schemas";

/** Column names that hold counts (num_ventas, cantidad, count_x, n_x, x_count, ...). */
const COUNT_LIKE = /^(num|nro|cantidad|cant|count|n)(_|$)|(_|^)(count|cantidad|qty)$/i;

/** Money-ish word: wins over a count prefix (cantidad_vendida_pesos is an amount). "total" is excluded on purpose: cantidad_total is a count. */
const MONEY_LIKE = /(pesos|monto|importe|ars|usd|eur|precio|facturacion)/i;

export function isCountLikeColumn(column: string): boolean {
  const name = column.trim();
  if (MONEY_LIKE.test(name)) return false;
  return COUNT_LIKE.test(name);
}

/**
 * Per-column format for table cells. The plan only declares one `valueFormat`
 * per widget, so count-like columns (never money) fall back to plain
 * "number" instead of inheriting "currency"/"percent".
 */
export function columnFormat(
  column: string,
  widgetFormat: ValueFormat | undefined,
): ValueFormat | undefined {
  return isCountLikeColumn(column) ? "number" : widgetFormat;
}
