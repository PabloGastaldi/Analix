/**
 * Single source of truth for how percentages travel from SQL to the screen.
 *
 * CONTRACT: a column shown with `valueFormat: "percent"` holds PERCENTAGE
 * POINTS — already multiplied by 100 (43.17 means 43,17%). `formatValue` only
 * appends "%" and never scales. The plan, chat and SQL-correction prompts all
 * embed this text so the model and the formatter cannot disagree.
 */
export const PERCENT_CONTRACT =
  "Porcentajes: cuando un valor sea un porcentaje (valueFormat 'percent'), el SQL debe devolverlo en PUNTOS PORCENTUALES, ya multiplicado por 100 (ej. 43.17 para 43,17%; usá `* 100`). El formateador NO vuelve a multiplicar: nunca devuelvas una fracción (0.4317) con valueFormat 'percent'.";
