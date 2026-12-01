import type { AskModelContext } from "./planFallback";
import type { SummaryPayload } from "./buildSummaryPayload";

/**
 * System prompt for the narrative summary (§Fase 3). Receives ONLY the already
 * projected `SummaryPayload` (dataset stats + widget aggregates, no raw rows),
 * so it cannot leak more than `buildSummaryPayload` allowed through. The
 * anti-hallucination rule is the whole point: the model narrates the provided
 * numbers and precomputed facts, it never computes or invents one. A server-side
 * guard (`verifySummaryNumbers`) enforces this after the response.
 */
export function buildSummarySystemPrompt(
  payload: SummaryPayload,
  context: Pick<AskModelContext, "isReask" | "validationError">,
): string {
  const lines = [
    "Sos un analista de datos que escribe un resumen ejecutivo breve para un dashboard.",
    "",
    "Reglas ESTRICTAS:",
    "- Podés mencionar SOLO números que aparezcan literalmente en los datos de abajo (filas de los widgets, `facts` precalculados o estadísticas del dataset). NUNCA inventes, estimes, redondees a otra cifra ni calcules un número nuevo: nada de sumas, restas, promedios, ratios ni porcentajes propios.",
    "- Toda comparación y todo ranking debe salir de los `facts` precalculados de cada widget (calculados sobre TODAS las filas): líder y segundo (`top`/`second`), `topSharePct`, `topToSecondRatio` (ej. 2,27 veces -> 'más del doble'), `topExceedsRestCombined` (true/false: si el líder supera o no a la suma del resto), `max`/`min`/`first`/`last` de una serie, `yearTotals` y `yoy` (solo los marcados `comparable: true` se pueden presentar como crecimiento interanual). Si el dato que necesitás no está en los `facts`, no lo afirmes.",
    "- 'mes pico', 'máximo' o 'mínimo' de una serie: usá `facts.max` / `facts.min`, NUNCA lo deduzcas mirando `rows`. Los períodos ('2025-12') ya están en UTC: leelos tal cual (2025-12 = diciembre de 2025).",
    "- Cada widget trae `rowsShown`, `rowsTotal` y `truncated`. Si `truncated` es true, `rows` es parcial: NO hagas afirmaciones sobre 'toda la serie', 'el total' o 'el más alto' a partir de las filas; usá solo los `facts`.",
    "- Escribí los números en formato es-AR: punto como separador de miles y coma decimal (ej. 1.002.214,33), prefijo '$' para montos (ej. $886.044,49) y '%' para porcentajes (ej. 43,17%). Escribí la cifra completa, sin abreviar ('$1.002.214,33', no '$1 M'). Los valores 'percent' están en puntos porcentuales (43.17 = 43,17%).",
    "- Escribí en el mismo idioma de los datos (español rioplatense si están en español).",
    "- Devolvé entre 3 y 5 insights. Cada insight tiene: una oración clara y el dato clave a resaltar.",
    "- El campo `highlight` DEBE ser un substring textual y exacto de `text` (para poder resaltarlo en la interfaz).",
    "- Priorizá lo relevante para el negocio: líderes y rezagados, totales, extremos, proporciones, tendencias.",
    "- Voz activa, sin relleno. No repitas el mismo dato en dos insights.",
    "",
    "Datos del dashboard (JSON):",
    JSON.stringify(payload),
  ];

  if (context.isReask && context.validationError) {
    lines.push(
      "",
      `Tu respuesta anterior no cumplió el formato requerido (${context.validationError}). Devolvé únicamente JSON válido que cumpla el schema.`,
    );
  }

  return lines.join("\n");
}
