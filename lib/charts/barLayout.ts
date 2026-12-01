/** Max categories a vertical (column) bar chart shows before switching to horizontal bars. */
export const MAX_VERTICAL_CATEGORIES = 5;
/**
 * Label budget for a vertical bar chart: categories × longest label (chars).
 * A half-width card fits ~60 chars of tick text, so 4 × "Computación" (44)
 * stays vertical while 5 × 13-char names (65) go horizontal.
 */
export const MAX_VERTICAL_LABEL_BUDGET = 60;

const ROW_HEIGHT = 28;
const CHART_PADDING = 32;
const MIN_CHART_HEIGHT = 140;
const MAX_CHART_HEIGHT = 560;
const CHAR_WIDTH = 6.5;
const MIN_AXIS_WIDTH = 56;
const MAX_AXIS_WIDTH = 220;
const MAX_LABEL_CHARS = 30;
/** Y-axis width used by vertical bar charts in ChartCard. */
export const VERTICAL_Y_AXIS_WIDTH = 68;
const LABEL_GAP = 8;

export type BarOrientation = "vertical" | "horizontal";

/**
 * Category bar charts with many bars or long names render horizontally, where
 * every label fits in full; Recharts otherwise auto-hides overlapping x ticks.
 */
export function chooseBarOrientation(labels: string[], chartWidth?: number): BarOrientation {
  if (labels.length > MAX_VERTICAL_CATEGORIES) return "horizontal";
  const longest = labels.reduce((max, l) => Math.max(max, l.length), 0);
  if (chartWidth && chartWidth > 0) {
    // Measured width: each column must hold its label plus a small gap.
    const plotWidth = chartWidth - VERTICAL_Y_AXIS_WIDTH - 16;
    const columnWidth = plotWidth / Math.max(labels.length, 1);
    return longest * CHAR_WIDTH + LABEL_GAP > columnWidth ? "horizontal" : "vertical";
  }
  return labels.length * longest > MAX_VERTICAL_LABEL_BUDGET ? "horizontal" : "vertical";
}

/** Truncates with an ellipsis; the full label stays available in the tooltip. */
export function truncateLabel(label: string, max: number = MAX_LABEL_CHARS): string {
  return label.length > max ? `${label.slice(0, Math.max(1, max - 1))}…` : label;
}

/** Y-axis gutter width (px) for horizontal bars, from the longest (truncated) label. */
export function horizontalAxisWidth(labels: string[]): number {
  const longest = labels.reduce((m, l) => Math.max(m, truncateLabel(l).length), 0);
  return Math.min(MAX_AXIS_WIDTH, Math.max(MIN_AXIS_WIDTH, Math.ceil(longest * CHAR_WIDTH) + 16));
}

/** Chart height (px) for horizontal bars: ~28px per bar plus padding, clamped. */
export function horizontalChartHeight(count: number): number {
  return Math.min(MAX_CHART_HEIGHT, Math.max(MIN_CHART_HEIGHT, count * ROW_HEIGHT + CHART_PADDING));
}
