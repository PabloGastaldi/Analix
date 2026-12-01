/**
 * Redacts cell values from a DuckDB error message before it leaves the
 * browser. DuckDB errors quote offending values, e.g.
 * `Could not convert string 'Juan Perez' to INT32`, so the raw message must
 * never be sent to the server/LLM as-is.
 *
 * - Single-quoted string literals (with `''` escapes) -> `'<redacted>'`.
 *   A `'` only OPENS a literal when it is not preceded by a letter/digit, so
 *   apostrophes in prose ("can't") do not shift quote pairing.
 * - Double-quoted segments are kept ONLY when they are known identifiers
 *   (table name or column names); any other double-quoted text -> `"<redacted>"`.
 * - Standalone numbers of 4+ digits outside quoted identifiers -> `<num>`.
 *
 * The error class and message skeleton are preserved so correction still works.
 */

const WORD_CHAR = /[A-Za-z0-9_]/;

/** Replaces single-quoted literals; an unterminated literal is redacted to the end. */
function redactLiterals(input: string): string {
  let out = "";
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    const prev = i > 0 ? input[i - 1]! : "";
    if (ch !== "'" || (prev !== "" && WORD_CHAR.test(prev))) {
      out += ch;
      i++;
      continue;
    }
    // Opening quote: scan to the closing one, honouring `''` escapes.
    i++;
    while (i < input.length) {
      if (input[i] === "'") {
        if (input[i + 1] === "'") {
          i += 2;
          continue;
        }
        i++;
        break;
      }
      i++;
    }
    out += "'<redacted>'";
  }
  return out;
}

export function redactSqlError(
  error: string,
  knownIdentifiers: readonly string[] = [],
): string {
  const known = new Set(knownIdentifiers.map((name) => name.toLowerCase()));

  // Split on double-quoted segments (`""` is an escaped quote); odd indexes
  // are the quoted segments, even indexes the text between them.
  return redactLiterals(error)
    .split(/("(?:[^"]|"")*")/)
    .map((part, index) => {
      if (index % 2 === 0) return part.replace(/\b\d{4,}\b/g, "<num>");
      const identifier = part.slice(1, -1).replace(/""/g, '"').toLowerCase();
      return known.has(identifier) || identifier === "<redacted>" ? part : '"<redacted>"';
    })
    .join("");
}
