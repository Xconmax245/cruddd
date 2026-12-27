/**
 * Picture-card helpers (BUILD_DIRECTIVE §4). Masks are stored as fractions of
 * the image size so they survive any display scale. Study hides all boxes and
 * highlights the one being asked.
 */

import { LIMITS } from "./types";

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const ALLOWED_IMAGE_EXTENSIONS = ["jpg", "png", "webp"] as const;

export type ImageKind = "jpg" | "png" | "webp";

export interface FractionBox {
  /** Top-left corner as fractions of image width/height (0..1). */
  x: number;
  y: number;
  w: number;
  h: number;
}

export const PATIENT_IMAGE_WARNING =
  "Do not upload pictures that could identify a patient (faces, names, hospital numbers, wristbands, or distinctive marks).";

export function extensionFor(kind: ImageKind): string {
  return kind === "jpg" ? "jpg" : kind;
}

export function mimeFor(kind: ImageKind): string {
  return kind === "jpg" ? "image/jpeg" : `image/${kind}`;
}

/** Detect the image kind from magic bytes rather than trusting the file name. */
export function sniffImageKind(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

export function isAllowedImageType(mime: string): boolean {
  return (ALLOWED_IMAGE_TYPES as readonly string[]).includes(mime.toLowerCase());
}

/** Validate an upload: allowed type and size limit. */
export function validateImageUpload(file: { type: string; size: number }): string | null {
  if (!isAllowedImageType(file.type)) return "Only JPG, PNG or WebP images are allowed.";
  if (file.size <= 0) return "The file is empty.";
  if (file.size > LIMITS.imageBytes * 3) {
    return "Image is too large. Images are compressed in your browser to about 200 KB before upload.";
  }
  return null;
}

/**
 * Compress a picture in the browser toward a target byte size by stepping
 * quality (and then dimensions) down. Works for JPEG/WebP output.
 */
export async function compressImageInBrowser(
  source: Blob,
  options: { maxBytes?: number; maxDimension?: number; mime?: "image/jpeg" | "image/webp" } = {},
): Promise<{ blob: Blob; width: number; height: number }> {
  const maxBytes = options.maxBytes ?? LIMITS.imageBytes;
  const maxDimension = options.maxDimension ?? 1600;
  const mime = options.mime ?? "image/jpeg";

  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    return { blob: source, width: 0, height: 0 };
  }

  const bitmap = await createImageBitmap(source);
  let scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  let best: { blob: Blob; width: number; height: number } | null = null;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    // Paint white behind transparent PNGs so JPEG output is not black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);

    for (const quality of [0.82, 0.72, 0.62, 0.52, 0.42, 0.32]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
      if (!blob) continue;
      best = { blob, width, height };
      if (blob.size <= maxBytes) {
        bitmap.close?.();
        return best;
      }
    }
    scale *= 0.8;
  }

  bitmap.close?.();
  if (!best) throw new Error("Could not compress the image in this browser.");
  return best;
}

/** Clamp a box to the unit square; used while drawing with touch. */
export function clampBox(box: FractionBox): FractionBox {
  const x = Math.min(Math.max(box.x, 0), 1);
  const y = Math.min(Math.max(box.y, 0), 1);
  const w = Math.max(0, Math.min(box.w, 1 - x));
  const h = Math.max(0, Math.min(box.h, 1 - y));
  return { x, y, w, h };
}

/** Normalise a drag (any direction) into a positive-size box in fractions. */
export function boxFromPoints(
  start: { x: number; y: number },
  end: { x: number; y: number },
): FractionBox {
  return clampBox({
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    w: Math.abs(end.x - start.x),
    h: Math.abs(end.y - start.y),
  });
}

/** Filters boxes that are too small to be intentional (accidental taps). */
export function isMeaningfulBox(box: FractionBox, minSize = 0.02): boolean {
  return box.w >= minSize && box.h >= minSize;
}

/** Validate a mask box is inside the image. */
export function isValidMaskBox(box: FractionBox): boolean {
  return (
    [box.x, box.y, box.w, box.h].every((v) => Number.isFinite(v) && v >= 0 && v <= 1) &&
    box.w > 0 &&
    box.h > 0 &&
    box.x + box.w <= 1.000001 &&
    box.y + box.h <= 1.000001
  );
}

/** Boxes overlap if their intersection area is positive. */
export function boxesOverlap(a: FractionBox, b: FractionBox): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
