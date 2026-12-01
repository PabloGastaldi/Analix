"use client";

import { domToJpeg, domToPng } from "modern-screenshot";
import { jsPDF } from "jspdf";
import { exportFilename } from "./filename";
import { computePdfSlices, parseCssColor } from "./pdfLayout";

/** Fallback page background (--background, light) if the live color can't be read. */
const FALLBACK_BACKGROUND = "#f6f5fc";
/** Outer margin (CSS px) around the captured content so cards and shadows don't touch the edge. */
const CAPTURE_PADDING = 24;
/** Capture pixel ratio; 2x is crisp without ballooning file size. */
const MAX_SCALE = 2;
const JPEG_QUALITY = 0.85;
/** PDF page margin in pt (A4 portrait, 595x842). */
const PDF_MARGIN = 28;

/** Solid page background actually in effect (dark mode aware). */
function pageBackground(): string {
  const body = getComputedStyle(document.body).backgroundColor;
  return parseCssColor(body) ? body : FALLBACK_BACKGROUND;
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Capture `node` with a solid background and `CAPTURE_PADDING` on all sides.
 * `data-exporting` (CSS in globals.css) neutralizes backdrop-filter, soft
 * shadows and animations for the duration. Padding is applied to the cloned
 * root with an explicit border-box size, so the content keeps its on-screen
 * width and layout.
 */
async function capture(
  node: HTMLElement,
  render: typeof domToPng | typeof domToJpeg,
  extra: { quality?: number } = {},
): Promise<{ dataUrl: string; background: string }> {
  const background = pageBackground();
  const width = node.offsetWidth + CAPTURE_PADDING * 2;
  const height = node.offsetHeight + CAPTURE_PADDING * 2;
  node.setAttribute("data-exporting", "true");
  try {
    await nextFrame();
    await nextFrame();
    const dataUrl = await render(node, {
      scale: MAX_SCALE,
      backgroundColor: background,
      width,
      height,
      style: {
        boxSizing: "border-box",
        width: `${width}px`,
        height: `${height}px`,
        padding: `${CAPTURE_PADDING}px`,
        margin: "0",
        backgroundColor: background,
      },
      ...extra,
    });
    return { dataUrl, background };
  } finally {
    node.removeAttribute("data-exporting");
  }
}

function triggerDownload(href: string, filename: string): void {
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo procesar la imagen del dashboard."));
    img.src = dataUrl;
  });
}

export async function exportDashboardToPng(node: HTMLElement): Promise<void> {
  const { dataUrl } = await capture(node, domToPng);
  triggerDownload(dataUrl, exportFilename("png"));
}

/**
 * PDF: capture as JPEG (q 0.85, ≤2x) instead of PNG — a photo-like dashboard
 * drops from ~19 MB to a few hundred KB. The image is fitted to the A4 printable
 * width; if taller than a page it is sliced into consecutive page-height crops
 * (re-encoded as JPEG), one per page.
 */
export async function exportDashboardToPdf(node: HTMLElement): Promise<void> {
  const { dataUrl, background } = await capture(node, domToJpeg, { quality: JPEG_QUALITY });
  const img = await loadImage(dataUrl);

  const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const { contentWidth, slices } = computePdfSlices(
    img.naturalWidth,
    img.naturalHeight,
    pageWidth,
    pageHeight,
    PDF_MARGIN,
  );
  const [r, g, b] = parseCssColor(background) ?? [246, 245, 252];

  slices.forEach((slice, index) => {
    if (index > 0) pdf.addPage();
    pdf.setFillColor(r, g, b);
    pdf.rect(0, 0, pageWidth, pageHeight, "F");

    let sliceUrl = dataUrl;
    if (slices.length > 1) {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = slice.sh;
      canvas.getContext("2d")?.drawImage(
        img, 0, slice.sy, img.naturalWidth, slice.sh, 0, 0, img.naturalWidth, slice.sh,
      );
      sliceUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    }
    pdf.addImage(sliceUrl, "JPEG", PDF_MARGIN, PDF_MARGIN, contentWidth, slice.dh);
  });
  pdf.save(exportFilename("pdf"));
}
