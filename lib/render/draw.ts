import { easeInQuad, easeOutCubic, hash, noise2, clamp } from "./math";

export type Ctx = CanvasRenderingContext2D;
export type Source = HTMLCanvasElement | HTMLImageElement;

export const COLORS = {
  bg: "#05070F",
  cobalt: "#1E40FF",
  blue: "#3B82F6",
  ice: "#9CC8FF",
  heat: "#FF4A2E",
  ember: "#FF8A3D",
  white: "#FFFFFF",
};

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

export type TextOpts = {
  family: string;
  weight?: number;
  size: number;
  color?: string;
  glow?: string | null;
  glowStrength?: number; // 0..~1.5
  tracking?: number; // em
  scaleX?: number; // <1 = condensed
  align?: "center" | "left" | "right";
  aberration?: number; // px of red/blue split
  italic?: boolean;
  alpha?: number;
};

const supportsLetterSpacing =
  typeof CanvasRenderingContext2D !== "undefined" && "letterSpacing" in CanvasRenderingContext2D.prototype;

function setFont(ctx: Ctx, o: TextOpts) {
  ctx.font = `${o.italic ? "italic " : ""}${o.weight ?? 700} ${Math.round(o.size)}px ${o.family}`;
}

/** Width of text at the given options (before scaleX). */
export function measure(ctx: Ctx, text: string, o: TextOpts): number {
  setFont(ctx, o);
  if (supportsLetterSpacing) ctx.letterSpacing = "0px";
  const track = (o.tracking ?? 0) * o.size;
  return ctx.measureText(text).width + track * Math.max(0, [...text].length - 1);
}

/** Largest font size ≤ maxSize so the text fits maxWidth. */
export function fitSize(ctx: Ctx, text: string, o: TextOpts, maxWidth: number): number {
  const w = measure(ctx, text, o) * (o.scaleX ?? 1);
  return w <= maxWidth ? o.size : Math.max(8, Math.floor((o.size * maxWidth) / w));
}

export function ellipsize(ctx: Ctx, text: string, o: TextOpts, maxWidth: number): string {
  if (measure(ctx, text, o) * (o.scaleX ?? 1) <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && measure(ctx, s + "…", o) * (o.scaleX ?? 1) > maxWidth) s = s.slice(0, -1);
  return s.trimEnd() + "…";
}

function fillTracked(ctx: Ctx, text: string, left: number, y: number, track: number) {
  if (supportsLetterSpacing || track === 0) {
    ctx.fillText(text, left, y);
    return;
  }
  let x = left;
  for (const ch of text) {
    ctx.fillText(ch, x, y);
    x += ctx.measureText(ch).width + track;
  }
}

/**
 * Poster text: layered blue glow (shadowBlur), red/blue chromatic split, crisp fill on top.
 */
export function drawText(ctx: Ctx, text: string, x: number, y: number, o: TextOpts) {
  const alpha = o.alpha ?? 1;
  if (alpha <= 0.002 || !text) return;
  const sx = o.scaleX ?? 1;
  const track = (o.tracking ?? 0) * o.size;
  const width = measure(ctx, text, o);
  const left = o.align === "left" ? 0 : o.align === "right" ? -width : -width / 2;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, 1);
  setFont(ctx, o);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  if (supportsLetterSpacing) ctx.letterSpacing = `${track}px`;

  const color = o.color ?? COLORS.white;
  const glow = o.glow === undefined ? COLORS.blue : o.glow;
  const gs = o.glowStrength ?? 1;

  // 1) glow passes
  if (glow && gs > 0) {
    ctx.fillStyle = color;
    ctx.shadowColor = glow;
    ctx.globalAlpha = alpha * Math.min(1, 0.55 * gs);
    ctx.shadowBlur = o.size * 0.6 * gs;
    fillTracked(ctx, text, left, 0, track);
    ctx.globalAlpha = alpha * Math.min(1, 0.8 * gs);
    ctx.shadowBlur = o.size * 0.18 * gs;
    fillTracked(ctx, text, left, 0, track);
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";
  }

  // 2) chromatic aberration (red left, blue right)
  const ab = o.aberration ?? 0;
  if (ab > 0.2) {
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = alpha * 0.75;
    ctx.fillStyle = "#ff2a1a";
    fillTracked(ctx, text, left - ab / sx, 0, track);
    ctx.fillStyle = "#1a5cff";
    fillTracked(ctx, text, left + ab / sx, 0, track);
    ctx.globalCompositeOperation = "source-over";
  }

  // 3) crisp fill
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  fillTracked(ctx, text, left, 0, track);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Shower-glass strips                                                 */
/* ------------------------------------------------------------------ */

type Strip = { x: number; w: number; i: number; h: number };
const layoutCache = new Map<string, Strip[]>();

function stripLayout(width: number, seed: number, min: number, max: number): Strip[] {
  const key = `${Math.round(width)}|${seed.toFixed(4)}|${min}|${max}`;
  const cached = layoutCache.get(key);
  if (cached) return cached;
  const out: Strip[] = [];
  let x = 0;
  let i = 0;
  while (x < width) {
    const h = hash(i * 13.37 + seed * 101);
    const w = Math.min(width - x, Math.round(min + h * (max - min)));
    out.push({ x, w, i, h });
    x += w;
    i++;
  }
  layoutCache.set(key, out);
  return out;
}

export type StripOpts = {
  intensity: number; // 0..1+ overall distortion
  seed?: number;
  drip?: number; // 0..1 how many strips drip
  reveal?: number; // 0..1 entry animation (strips fall into place)
  alpha?: number;
  stripMin?: number;
  stripMax?: number;
  amp?: number; // max vertical offset in px at intensity 1
};

/**
 * Draws `src` into (dx, dy, dw, dh) sliced into thin vertical strips; each strip is offset and
 * stretched vertically by noise(time), some strips drip downward. This is the signature look.
 */
export function drawStrips(ctx: Ctx, src: Source, dx: number, dy: number, dw: number, dh: number, t: number, o: StripOpts) {
  const sw = (src as HTMLCanvasElement).width;
  const sh = (src as HTMLCanvasElement).height;
  if (!sw || !sh) return;
  const seed = o.seed ?? 0.5;
  const amp = o.amp ?? 46;
  const I = o.intensity;
  const drip = o.drip ?? 1;
  const reveal = o.reveal ?? 1;
  const baseAlpha = o.alpha ?? 1;
  const strips = stripLayout(dw, seed, o.stripMin ?? 3, o.stripMax ?? 6);

  ctx.save();
  for (const s of strips) {
    let a = baseAlpha * (0.82 + 0.18 * s.h);
    const n1 = noise2(s.i * 0.09 + seed * 10, t * 0.55);
    const n2 = noise2(s.i * 0.41 + 50, t * 2.1 + seed * 3);
    let yOff = (n1 * 0.75 + n2 * 0.35 * I) * amp * I;
    const stretch = 1 + Math.abs(n1) * 0.12 * I;

    if (reveal < 1) {
      const delay = hash(s.i * 3.1 + seed) * 0.45;
      const p = clamp((reveal - delay) / 0.55);
      yOff -= (1 - easeOutCubic(p)) * dh * 0.35;
      a *= p;
    }
    if (a <= 0.01) continue;

    const hh = dh * stretch;
    const top = dy + yOff - (hh - dh) / 2;
    const sx = (s.x / dw) * sw;
    const sW = Math.max(1, (s.w / dw) * sw);
    ctx.globalAlpha = a;
    ctx.drawImage(src, sx, 0, sW, sh, dx + s.x, top, s.w + 0.6, hh);

    // dripping strips: the bottom of the strip runs downward and fades
    if (s.h < 0.16 * drip && I > 0.02) {
      const ph = (t * (0.18 + s.h) + s.h * 9.1) % 1;
      const len = easeInQuad(ph) * dh * 0.28 * Math.min(1, I * 1.4);
      if (len > 1) {
        ctx.globalAlpha = a * (1 - ph) * 0.85;
        ctx.drawImage(src, sx, sh * 0.86, sW, sh * 0.14, dx + s.x, top + hh - 2, s.w + 0.6, len);
      }
    }
  }
  ctx.restore();
}
