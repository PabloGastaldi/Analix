export interface PdfSlice {
  /** Source rows (image px) to crop. */
  sy: number;
  sh: number;
  /** Height (pt) the crop occupies on the page. */
  dh: number;
}

/**
 * Splits a captured image into page-sized slices. The image is scaled to the
 * printable width; if the scaled height exceeds one page it is cut into
 * consecutive page-height crops (simple and robust: a card may straddle a page
 * break, in exchange for no layout analysis).
 */
export function computePdfSlices(
  imgWidth: number,
  imgHeight: number,
  pageWidth: number,
  pageHeight: number,
  margin: number,
): { contentWidth: number; slices: PdfSlice[] } {
  const contentWidth = pageWidth - margin * 2;
  const contentHeight = pageHeight - margin * 2;
  const ptPerPx = contentWidth / imgWidth;
  const scaledHeight = imgHeight * ptPerPx;

  if (scaledHeight <= contentHeight) {
    return { contentWidth, slices: [{ sy: 0, sh: imgHeight, dh: scaledHeight }] };
  }

  const sliceSrcHeight = Math.floor(contentHeight / ptPerPx);
  const slices: PdfSlice[] = [];
  for (let sy = 0; sy < imgHeight; sy += sliceSrcHeight) {
    const sh = Math.min(sliceSrcHeight, imgHeight - sy);
    slices.push({ sy, sh, dh: sh * ptPerPx });
  }
  return { contentWidth, slices };
}

/** Parses "#rgb", "#rrggbb" or "rgb(r, g, b)" into [r, g, b]; null if unrecognized or transparent. */
export function parseCssColor(value: string): [number, number, number] | null {
  const v = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(v);
  if (rgb) {
    if (rgb[4] !== undefined && Number(rgb[4]) === 0) return null;
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  }
  return null;
}
