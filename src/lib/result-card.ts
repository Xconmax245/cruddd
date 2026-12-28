"use client";

/**
 * WhatsApp result card renderer.
 *
 * Draws a branded 1080x1350 PNG entirely on the client (no external images,
 * no server calls) with the student's score, streak, pack/challenge and link.
 * Text is fitted/wrapped so long pack titles and links never overflow.
 */

export interface ResultCardPayload {
  /** Student first name, omitted for guest runs. */
  name?: string;
  title: string;
  course?: string;
  score: number;
  total: number;
  accuracy: number;
  durationMs?: number;
  message?: string;
  link: string;
  linkLabel: string;
  /** Small label above the pack title, e.g. "Challenge result". */
  eyebrow?: string;
}

interface RenderPayload extends ResultCardPayload {
  streak: number;
}

const W = 1080;
const H = 1350;
const M = 84;

const C = {
  cloud: "#FDFCFF",
  ink: "#19171F",
  lavender: "#B9A7F5",
  lavenderDeep: "#8D78DB",
  lilac: "#EDE7FF",
  lime: "#C7F36B",
  border: "#E9E5EF",
} as const;

function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
): void {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  stroke: string,
  lineWidth = 2,
): void {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string): void {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in c) c.letterSpacing = value;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || current === "") {
      current = candidate;
      continue;
    }
    lines.push(current);
    current = word;
    if (lines.length === maxLines) {
      current = "";
      break;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length === maxLines) {
    const consumed = lines.join(" ").length;
    if (consumed < text.replace(/\s+/g, " ").trim().length) {
      let last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
      lines[maxLines - 1] = `${last.trimEnd()}…`;
    }
  }
  return lines;
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  family: string,
  startSize: number,
  minSize: number,
  maxWidth: number,
): number {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  }
  return minSize;
}

function formatCardDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

async function loadFonts(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  try {
    await Promise.all([
      document.fonts.load('400 120px "Manosque"'),
      document.fonts.load('500 60px "Chillax"'),
    ]);
    await document.fonts.ready;
  } catch {
    // Canvas falls back to the system fonts; the card still renders.
  }
}

export async function renderResultCard(payload: RenderPayload): Promise<Blob> {
  await loadFonts();

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is not available in this browser.");

  const score = Math.max(0, Math.round(payload.score));
  const total = Math.max(0, Math.round(payload.total));
  const streak = Math.max(0, Math.round(payload.streak));
  const pct = total > 0 ? Math.round((score / total) * 100) : Math.round(payload.accuracy * 100);

  // Background.
  ctx.fillStyle = C.cloud;
  ctx.fillRect(0, 0, W, H);

  const wash = ctx.createRadialGradient(1030, 40, 20, 1030, 40, 760);
  wash.addColorStop(0, alpha(C.lavender, 0.52));
  wash.addColorStop(0.55, alpha(C.lavender, 0.16));
  wash.addColorStop(1, alpha(C.lavender, 0));
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, W, H);

  const limeWash = ctx.createRadialGradient(40, 1320, 10, 40, 1320, 420);
  limeWash.addColorStop(0, alpha(C.lime, 0.3));
  limeWash.addColorStop(1, alpha(C.lime, 0));
  ctx.fillStyle = limeWash;
  ctx.fillRect(0, 900, 520, 450);

  // Decorative shapes (soft, restrained).
  ctx.save();
  ctx.translate(984, 236);
  ctx.rotate(0.22);
  fillRoundRect(ctx, -42, -42, 84, 84, 24, C.lime);
  ctx.restore();

  ctx.save();
  ctx.translate(916, 162);
  ctx.rotate(-0.14);
  strokeRoundRect(ctx, -34, -34, 68, 68, 20, alpha(C.ink, 0.14), 4);
  ctx.restore();

  // Brand row.
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.ink;
  ctx.font = '500 62px "Chillax", system-ui, sans-serif';
  setLetterSpacing(ctx, "-3px");
  ctx.fillText("crudd", M - 2, 116);
  const brandWidth = ctx.measureText("crudd").width;
  setLetterSpacing(ctx, "0px");
  ctx.beginPath();
  ctx.arc(M - 2 + brandWidth + 10, 98, 9, 0, Math.PI * 2);
  ctx.fillStyle = C.lime;
  ctx.fill();

  ctx.fillStyle = alpha(C.ink, 0.42);
  ctx.font = '500 17px "Chillax", system-ui, sans-serif';
  ctx.textAlign = "right";
  setLetterSpacing(ctx, "4px");
  ctx.fillText("IMPERVIAX DEPT", W - M, 108);
  setLetterSpacing(ctx, "0px");
  ctx.textAlign = "left";

  // Headline.
  const headline = payload.message?.trim() || (pct >= 80 ? "You're cooking." : pct >= 50 ? "Not bad. Not bad at all." : "Respectfully, revise this.");
  ctx.fillStyle = C.ink;
  ctx.font = '400 102px "Manosque", Georgia, serif';
  const headlineLines = wrapLines(ctx, headline, W - M * 2 - 20, 2);
  let headlineY = 252;
  for (const line of headlineLines) {
    ctx.fillText(line, M - 4, headlineY);
    headlineY += 96;
  }

  // Score panel.
  const panelX = M;
  const panelY = 398;
  const panelW = W - M * 2;
  const panelH = 430;
  fillRoundRect(ctx, panelX, panelY, panelW, panelH, 50, C.ink);
  ctx.save();
  roundRectPath(ctx, panelX, panelY, panelW, panelH, 50);
  ctx.clip();
  const panelGlow = ctx.createRadialGradient(panelX + panelW - 50, panelY + 10, 10, panelX + panelW - 50, panelY + 10, 540);
  panelGlow.addColorStop(0, alpha(C.lavender, 0.34));
  panelGlow.addColorStop(1, alpha(C.lavender, 0));
  ctx.fillStyle = panelGlow;
  ctx.fillRect(panelX, panelY, panelW, panelH);
  ctx.restore();

  // Score label + number.
  ctx.fillStyle = alpha(C.cloud, 0.55);
  ctx.font = '500 17px "Chillax", system-ui, sans-serif';
  setLetterSpacing(ctx, "5px");
  ctx.fillText("SCORE", panelX + 50, panelY + 78);
  setLetterSpacing(ctx, "-4px");
  ctx.fillStyle = C.cloud;
  const scoreSize = String(score).length >= 3 ? 164 : 210;
  ctx.font = `500 ${scoreSize}px "Chillax", system-ui, sans-serif`;
  ctx.fillText(String(score), panelX + 42, panelY + 264);
  const scoreWidth = ctx.measureText(String(score)).width;
  setLetterSpacing(ctx, "-1px");
  ctx.fillStyle = alpha(C.cloud, 0.4);
  ctx.font = '500 78px "Chillax", system-ui, sans-serif';
  const denomY = panelY + 264 - (scoreSize >= 200 ? 8 : 4);
  ctx.fillText(`/${total}`, panelX + 42 + scoreWidth + 16, denomY);
  setLetterSpacing(ctx, "0px");

  // Accuracy pill + duration.
  const pillText = `${pct}% correct`;
  ctx.font = '500 27px "Chillax", system-ui, sans-serif';
  const pillTextW = ctx.measureText(pillText).width;
  const pillW = pillTextW + 56;
  const pillH = 58;
  const pillX = panelX + 48;
  const pillY = panelY + 316;
  fillRoundRect(ctx, pillX, pillY, pillW, pillH, 29, C.lime);
  ctx.fillStyle = C.ink;
  ctx.fillText(pillText, pillX + 28, pillY + 38);
  if (typeof payload.durationMs === "number" && Number.isFinite(payload.durationMs)) {
    ctx.fillStyle = alpha(C.cloud, 0.6);
    ctx.font = '500 25px "Chillax", system-ui, sans-serif';
    ctx.fillText(`in ${formatCardDuration(payload.durationMs)}`, pillX + pillW + 24, pillY + 38);
  }

  // Streak card inside the ink panel.
  const streakX = panelX + panelW - 316;
  const streakY = panelY + 66;
  const streakW = 270;
  const streakH = 298;
  fillRoundRect(ctx, streakX, streakY, streakW, streakH, 38, C.lime);
  ctx.fillStyle = alpha(C.ink, 0.58);
  ctx.font = '500 16px "Chillax", system-ui, sans-serif';
  setLetterSpacing(ctx, "4px");
  ctx.fillText("STREAK", streakX + 34, streakY + 58);
  setLetterSpacing(ctx, "-3px");
  const streakText = String(streak);
  ctx.font = `400 ${streakText.length >= 3 ? 96 : 132}px "Manosque", Georgia, serif`;
  ctx.fillStyle = C.ink;
  ctx.fillText(streakText, streakX + 30, streakY + 198);
  setLetterSpacing(ctx, "0px");
  ctx.font = '500 23px "Chillax", system-ui, sans-serif';
  ctx.fillStyle = alpha(C.ink, 0.68);
  ctx.fillText(streak === 1 ? "day in a row" : "days in a row", streakX + 34, streakY + 250);

  // Pack / challenge title.
  const eyebrow = payload.eyebrow?.trim() || "Study run";
  ctx.fillStyle = alpha(C.ink, 0.42);
  ctx.font = '500 16px "Chillax", system-ui, sans-serif';
  setLetterSpacing(ctx, "4px");
  ctx.fillText(eyebrow.toUpperCase(), M + 2, panelY + panelH + 66);
  setLetterSpacing(ctx, "0px");

  const title = payload.title?.trim() || "Flashcards";
  ctx.fillStyle = C.ink;
  ctx.font = '400 56px "Manosque", Georgia, serif';
  const titleLines = wrapLines(ctx, title, W - M * 2, 2);
  let titleY = panelY + panelH + 134;
  for (const line of titleLines) {
    ctx.fillText(line, M - 1, titleY);
    titleY += 60;
  }

  const byline = [payload.course?.trim(), payload.name?.trim()].filter(Boolean).join(" · ");
  if (byline) {
    ctx.fillStyle = alpha(C.ink, 0.48);
    ctx.font = '500 23px "Chillax", system-ui, sans-serif';
    const bylineTrimmed = byline.length > 64 ? `${byline.slice(0, 61)}…` : byline;
    ctx.fillText(bylineTrimmed, M + 2, 1088);
  }

  // Link card pinned near the bottom.
  const linkX = M;
  const linkY = 1154;
  const linkW = W - M * 2;
  const linkH = 124;
  ctx.save();
  ctx.shadowColor = alpha(C.ink, 0.09);
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  fillRoundRect(ctx, linkX, linkY, linkW, linkH, 32, C.cloud);
  ctx.restore();
  strokeRoundRect(ctx, linkX, linkY, linkW, linkH, 32, C.border, 2);

  ctx.fillStyle = alpha(C.ink, 0.44);
  ctx.font = '500 14px "Chillax", system-ui, sans-serif';
  setLetterSpacing(ctx, "3px");
  ctx.fillText(payload.linkLabel.toUpperCase(), linkX + 40, linkY + 46);
  setLetterSpacing(ctx, "0px");

  const cleanLink = payload.link.replace(/^https?:\/\//, "");
  const linkMaxWidth = linkW - 40 - 102;
  const linkSize = fitFontSize(ctx, cleanLink, 500, '"Chillax", system-ui, sans-serif', 30, 17, linkMaxWidth);
  ctx.fillStyle = C.ink;
  ctx.font = `500 ${linkSize}px "Chillax", system-ui, sans-serif`;
  let linkText = cleanLink;
  if (ctx.measureText(linkText).width > linkMaxWidth) {
    while (linkText.length > 4 && ctx.measureText(`${linkText}…`).width > linkMaxWidth) linkText = linkText.slice(0, -1);
    linkText = `${linkText}…`;
  }
  ctx.fillText(linkText, linkX + 40, linkY + 90);

  // Arrow button inside the link card.
  const arrowCx = linkX + linkW - 66;
  const arrowCy = linkY + linkH / 2;
  ctx.beginPath();
  ctx.arc(arrowCx, arrowCy, 32, 0, Math.PI * 2);
  ctx.fillStyle = C.lime;
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 4.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(arrowCx - 11, arrowCy);
  ctx.lineTo(arrowCx + 9, arrowCy);
  ctx.moveTo(arrowCx + 1, arrowCy - 9);
  ctx.lineTo(arrowCx + 10, arrowCy);
  ctx.lineTo(arrowCx + 1, arrowCy + 9);
  ctx.stroke();

  // Footer tagline.
  ctx.fillStyle = alpha(C.ink, 0.36);
  ctx.font = '500 19px "Chillax", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText("Study like your grades depend on it.", W / 2, 1324);
  ctx.textAlign = "left";

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode the result card image."));
    }, "image/png");
  });
}
