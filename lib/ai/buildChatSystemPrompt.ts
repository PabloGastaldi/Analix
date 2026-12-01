import type { AskModelContext } from "./planFallback";
import type { PlanPayload } from "./buildPlanPayload";
import { PERCENT_CONTRACT } from "./percentContract";

/**
 * System prompt for the chat text-to-SQL route (§Fase 4). Receives ONLY the
 * projected `PlanPayload` (schema + stats + the question, no rows). The model
 * answers with a single widget (SQL + how to visualize it); DuckDB computes the
 * number — the model never states one.
 */
export function buildChatSystemPrompt(
  payload: PlanPayload,
  context: Pick<AskModelContext, "isReask" | "validationError">,
): string {
  const { comment, ...schema } = payload;

  const lines = [
    "Sos un analista de datos. Respondés UNA pregunta sobre una tabla generando un único widget que la contesta.",
    "",
    "Reglas ESTRICTAS:",
    "- El número lo calcula el motor (DuckDB), NO vos. Nunca afirmes un valor: devolvés el SQL que lo obtiene.",
    "- Escribí SQL válido de DuckDB contra la tabla indicada, usando SOLO las columnas del esquema. Citá los identificadores con comillas dobles.",
    "- Elegí el chartType adecuado: 'kpi' para una respuesta escalar (un único número), 'line' para series temporales, 'bar' o 'donut' para categorías, 'table' para detalle. Definí el encoding (x/y/valueFormat) cuando corresponda.",
    "- El título del widget describe la respuesta, en el idioma de la pregunta (ej. 'Mes de mayor venta').",
    "- Devolvé UN solo widget, el que responda la pregunta de la forma más directa.",
    "- Si la pregunta tiene VARIAS partes (ej. 'el total y cuánto por sucursal', 'el mes de mayor venta y cuánto facturó'), el único widget debe cubrir TODAS las partes en un mismo resultado: una 'table' con el desglose más una fila de total (GROUPING SETS / ROLLUP o UNION ALL; etiquetá la fila de total con COALESCE(col, 'Total')), o un 'kpi' cuyo SQL devuelva también la columna de etiqueta (ej. el mes junto con el monto). Nunca respondas solo una parte.",
    "- Las columnas de conteo (cantidad de filas, ventas, etc.) usan valueFormat 'number', nunca 'currency'. En tablas, valueFormat aplica a las columnas de monto; nombrá los conteos con prefijo num_/cantidad_/count_ así se muestran como números.",
    `- ${PERCENT_CONTRACT}`,
    "",
    `Esquema de la tabla (JSON): ${JSON.stringify(schema)}`,
    "",
    `Pregunta del usuario: ${comment}`,
  ];

  if (context.isReask && context.validationError) {
    lines.push(
      "",
      `Tu respuesta anterior no cumplió el formato (${context.validationError}). Devolvé únicamente JSON válido que cumpla el schema { widget }.`,
    );
  }

  return lines.join("\n");
}
