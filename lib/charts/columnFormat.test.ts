import { describe, expect, it } from "vitest";
import { columnFormat, isCountLikeColumn } from "./columnFormat";

describe("columnFormat", () => {
  it.each(["num_ventas", "cantidad", "cantidad_vendida", "cantidad_total", "count_rows", "n_items", "ventas_count", "count"])(
    "treats %s as a count",
    (name) => expect(isCountLikeColumn(name)).toBe(true),
  );

  it.each(["cantidad_vendida_pesos", "cant_total_pesos", "total", "facturacion", "numero_factura_total", "sucursal", "account"])(
    "does not treat %s as a count",
    (name) => expect(isCountLikeColumn(name)).toBe(false),
  );

  it("overrides currency with number for count columns", () => {
    expect(columnFormat("num_ventas", "currency")).toBe("number");
  });

  it("keeps the widget format for other columns", () => {
    expect(columnFormat("total", "currency")).toBe("currency");
    expect(columnFormat("total", undefined)).toBeUndefined();
  });
});
