import type { DashboardSummary, SummaryInsight } from "@/lib/schemas";
import type { SummaryPayload } from "./buildSummaryPayload";

/**
 * H5 guard: every number the model writes must exist in the payload it was
 * given (rows, facts or dataset stats). Insights with a number we cannot trace
 * back are dropped; numbers that verify are rewritten to es-AR
 * ("1.002.214,33", comma decimal, dot thousands) so the narrative matches the
 * dashboard. Pure — no I/O, no data values are ever logged.
 */

/** Bare integers up to this size ("3 regiones", "15 de marzo") are not checked. */
const EXEMPT_BARE_INTEGER_MAX = 31;

/** Collect (absolute values of) every number the model was allowed to see. */
export function collectPayloadNumbers(payload: unknown): number[] {
  const out = new Set<number>();
  const visit = (value: unknown): void => {
    if (typeof value === "number") {
      if (Number.isFinite(value)) out.add(Math.abs(value)); // sign-agnostic: tokens carry no sign
    } else if (typeof value === "string") {
      // Periods ("2025-12"), labels with digits and string stats ("19.5").
      for (const match of value.matchAll(/\d+(?:\.\d+)?/g)) out.add(Number(match[0]));
    } else if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (value && typeof value === "object") {
      Object.values(value).forEach(visit);
    }
  };
  visit(payload);
  return [...out];
}

interface Candidate {
  value: number;
  decimals: number;
  /** "es" reading is already es-AR (or has no separators); "us" needs rewriting. */
  style: "es" | "us";
}

/** Every plausible reading of a numeric token, es-AR reading first. */
function candidatesFor(token: string): Candidate[] {
  const hasDot = token.includes(".");
  const hasComma = token.includes(",");
  const make = (intPart: string, frac: string, style: "es" | "us"): Candidate => ({
    value: Number(`${intPart}${frac ? "." + frac : ""}`),
    decimals: frac.length,
    style,
  });
  const strip = (s: string, ch: string) => s.split(ch).join("");

  if (!hasDot && !hasComma) return [make(token, "", "es")];

  if (hasDot && hasComma) {
    const dotLast = token.lastIndexOf(".") > token.lastIndexOf(",");
    const dec = dotLast ? "." : ",";
    const thou = dotLast ? "," : ".";
    const idx = token.lastIndexOf(dec);
    const intPart = strip(token.slice(0, idx), thou);
    const frac = token.slice(idx + 1);
    if (token.slice(0, idx).includes(dec)) return [];
    return [make(intPart, frac, dotLast ? "us" : "es")];
  }

  const sep = hasDot ? "." : ",";
  const parts = token.split(sep);
  if (parts.length > 2) {
    // Repeated separator: must be thousands grouping.
    if (parts.slice(1).some((p) => p.length !== 3)) return [];
    return [make(parts.join(""), "", sep === "." ? "es" : "us")];
  }
  const [intPart, frac] = parts as [string, string];
  const out: Candidate[] = [];
  if (sep === ",") {
    out.push(make(intPart, frac, "es")); // decimal comma
    if (frac.length === 3 && intPart.length <= 3) out.push(make(intPart + frac, "", "us"));
  } else {
    if (frac.length === 3 && intPart.length <= 3) out.push(make(intPart + frac, "", "es"));
    out.push(make(intPart, frac, "us")); // decimal point
  }
  return out;
}

const SUFFIX_MULTIPLIER: Record<string, number> = {
  millon: 1e6,
  millones: 1e6,
  m: 1e6,
  mil: 1e3,
  k: 1e3,
};

interface NumberToken {
  start: number;
  end: number;
  raw: string;
  multiplier: number;
  /** A "$"/"%" or ratio word is attached: never exempt as a bare integer. */
  marked: boolean;
}

/** Words after a number that make it a ratio/percent claim, never a plain count. */
const RATIO_WORD_RE = /^\s*(puntos?\b|pp\b|p\.p\.|veces\b|vez\b|x\b|por\s+ciento\b|%)/i;

const TOKEN_RE =
  /(\$\s?)?(\d(?:[\d.,]*\d)?)(\s?%)?(?:\s(millones|millón|millon|mil)\b|(?<=\d)([MK])\b)?/g;

function extractTokens(text: string): NumberToken[] {
  const tokens: NumberToken[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const index = m.index ?? 0;
    const numberStart = index + (m[1]?.length ?? 0);
    const raw = m[2]!;
    const suffix = (m[4] ?? m[5])?.toLowerCase().replace("ó", "o");
    tokens.push({
      start: numberStart,
      end: numberStart + raw.length,
      raw,
      multiplier: suffix ? (SUFFIX_MULTIPLIER[suffix] ?? 1) : 1,
      marked: Boolean(m[1] || m[3]) || RATIO_WORD_RE.test(text.slice(numberStart + raw.length)),
    });
  }
  return tokens;
}

/**
 * Rounding (|diff| <= half a unit of the last displayed digit) or truncation
 * (the shown value is at most one unit below the real one).
 */
function matches(payloadNumbers: number[], candidate: Candidate, multiplier: number): boolean {
  const scaled = candidate.value * multiplier;
  const unit = Math.pow(10, -candidate.decimals) * multiplier;
  const eps = 1e-9 * Math.max(1, unit);
  return payloadNumbers.some((p) => {
    const diff = p - scaled;
    return Math.abs(diff) <= 0.5 * unit + eps || (diff >= -eps && diff < unit);
  });
}

function formatEsAr(value: number, decimals: number): string {
  return value.toLocaleString("es-AR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

interface Replacement {
  start: number;
  end: number;
  out: string;
}

interface FieldResult {
  ok: boolean;
  text: string;
  replacements: Replacement[];
}

function verifyField(field: string, payloadNumbers: number[]): FieldResult {
  const replacements: Replacement[] = [];
  for (const token of extractTokens(field)) {
    const hasSeparator = /[.,]/.test(token.raw);
    const exempt =
      !hasSeparator &&
      !token.marked &&
      token.multiplier === 1 &&
      Number(token.raw) <= EXEMPT_BARE_INTEGER_MAX;
    if (exempt) continue;
    const hit = candidatesFor(token.raw).find((c) => matches(payloadNumbers, c, token.multiplier));
    if (!hit) return { ok: false, text: field, replacements: [] };
    // en-US -> es-AR; with a suffix ("1.5 millones") only the separators change.
    if (hit.style === "us") {
      replacements.push({ start: token.start, end: token.end, out: formatEsAr(hit.value, hit.decimals) });
    }
  }
  return { ok: true, text: applyReplacements(field, replacements, 0, field.length), replacements };
}

/** Applies `replacements` to field[from, to), widening the range to whole replaced tokens. */
function applyReplacements(field: string, replacements: Replacement[], from: number, to: number): string {
  let lo = from;
  let hi = to;
  for (const r of replacements) {
    if (r.start < hi && r.end > lo) {
      lo = Math.min(lo, r.start);
      hi = Math.max(hi, r.end);
    }
  }
  let out = "";
  let cursor = lo;
  for (const r of replacements) {
    if (r.start < lo || r.end > hi) continue;
    out += field.slice(cursor, r.start) + r.out;
    cursor = r.end;
  }
  return out + field.slice(cursor, hi);
}

export interface VerifyResult {
  /** null when every insight was dropped. */
  summary: DashboardSummary | null;
  dropped: number;
}

function firstNumberToken(text: string): string | undefined {
  return extractTokens(text)[0]?.raw;
}

/**
 * Keeps only insights whose numbers all trace back to `payload`, normalizing
 * en-US formatted numbers to es-AR. A highlight that is a substring of the text
 * is not verified on its own (the text already was); it is re-derived from the
 * normalized text so it stays a substring.
 */
export function verifySummaryNumbers(
  summary: DashboardSummary,
  payload: SummaryPayload,
): VerifyResult {
  const allowed = collectPayloadNumbers(payload);
  const kept: SummaryInsight[] = [];

  for (const insight of summary.insights) {
    const text = verifyField(insight.text, allowed);
    if (!text.ok) continue;

    let finalHighlight: string;
    const at = insight.text.indexOf(insight.highlight);
    if (insight.highlight !== "" && at >= 0) {
      finalHighlight = applyReplacements(insight.text, text.replacements, at, at + insight.highlight.length);
    } else {
      const highlight = verifyField(insight.highlight, allowed);
      if (!highlight.ok) continue;
      finalHighlight = highlight.text;
      if (!text.text.includes(finalHighlight)) {
        finalHighlight = firstNumberToken(text.text) ?? finalHighlight;
        if (!text.text.includes(finalHighlight)) continue;
      }
    }
    kept.push({ text: text.text, highlight: finalHighlight });
  }

  const dropped = summary.insights.length - kept.length;
  return { summary: kept.length > 0 ? { insights: kept } : null, dropped };
}
