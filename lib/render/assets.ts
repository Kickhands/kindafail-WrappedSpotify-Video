import type { WrappedData } from "../types";
import { hashStr, rng } from "./math";

export const W = 1080;
export const H = 1920;
export const FPS = 30;
export const DURATION = 25;
export const TOTAL_FRAMES = FPS * DURATION;

export type Fonts = { serif: string; wide: string; sans: string };

export type ReelAssets = {
  fonts: Fonts;
  artist: HTMLCanvasElement; // graded #1 artist image (square)
  covers: HTMLCanvasElement[]; // graded covers for top tracks
  grain: HTMLCanvasElement[]; // film-grain tiles
  bg: HTMLCanvasElement; // static background
  streaks: HTMLCanvasElement; // vertical light streaks (full size)
  scratch: HTMLCanvasElement; // full-frame copy for frame-level glitch
  bloom: HTMLCanvasElement; // small canvas for cheap bloom
};

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/* ------------------------------------------------------------------ */
/* Fonts & images                                                      */
/* ------------------------------------------------------------------ */

export async function preloadFonts(f: Fonts) {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.all([
    document.fonts.load(`700 100px ${f.serif}`, "Wrapped"),
    document.fonts.load(`900 100px ${f.serif}`, "Wrapped"),
    document.fonts.load(`italic 700 100px ${f.serif}`, "Your Music"),
    document.fonts.load(`800 100px ${f.wide}`, "ABC"),
    document.fonts.load(`400 100px ${f.sans}`, "ABC"),
    document.fonts.load(`700 100px ${f.sans}`, "ABC"),
    document.fonts.load(`800 100px ${f.sans}`, "ABC"),
  ]).catch(() => undefined);
  await document.fonts.ready;
}

function loadImage(url: string, timeoutMs = 10000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    const timer = setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

/* ------------------------------------------------------------------ */
/* Colour grading: blue duotone + thermal heat patch                   */
/* ------------------------------------------------------------------ */

type Stop = [number, [number, number, number]];
function lut(stops: Stop[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let k = 0;
    while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
    const [a, ca] = stops[k];
    const [b, cb] = stops[k + 1];
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    for (let c = 0; c < 3; c++) out[i * 3 + c] = ca[c] + (cb[c] - ca[c]) * t;
  }
  return out;
}

const BLUE = lut([
  [0, [5, 7, 15]],
  [0.28, [14, 28, 120]],
  [0.5, [30, 64, 255]],
  [0.72, [59, 130, 246]],
  [0.88, [156, 200, 255]],
  [1, [255, 255, 255]],
]);
const HEAT = lut([
  [0, [20, 8, 40]],
  [0.35, [120, 20, 70]],
  [0.6, [255, 74, 46]],
  [0.82, [255, 138, 61]],
  [1, [255, 228, 160]],
]);

function grade(canvas: HTMLCanvasElement, seed: number) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const { width: w, height: h } = canvas;
  let img: ImageData;
  try {
    img = ctx.getImageData(0, 0, w, h);
  } catch {
    return; // tainted (shouldn't happen: images are proxied same-origin)
  }
  const d = img.data;
  const r = rng(seed);
  const hx = 0.55 + r() * 0.3;
  const hy = 0.2 + r() * 0.35;
  const hr = 0.38 + r() * 0.14;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let l = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      l = Math.min(1, Math.max(0, (l - 0.5) * 1.25 + 0.5)); // contrast
      const li = (l * 255) | 0;
      // heat mask: soft radial patch, only where bright
      const dx = x / w - hx;
      const dy = y / h - hy;
      const dist = Math.sqrt(dx * dx + dy * dy) / hr;
      let m = 1 - Math.min(1, dist);
      m = m * m * (3 - 2 * m) * Math.min(1, Math.max(0, (l - 0.2) / 0.35)) * 0.95;
      // vignette
      const vx = x / w - 0.5;
      const vy = y / h - 0.5;
      const vig = 1 - Math.min(0.55, (vx * vx + vy * vy) * 1.1);
      for (let c = 0; c < 3; c++) {
        const v = BLUE[li * 3 + c] * (1 - m) + HEAT[li * 3 + c] * m;
        d[i + c] = v * vig;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/* ------------------------------------------------------------------ */
/* Procedural art for sources without images (history files, sample)   */
/* ------------------------------------------------------------------ */

function proceduralPortrait(size: number, seed: number): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const ctx = c.getContext("2d")!;
  const r = rng(seed);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  const blob = (x: number, y: number, rad: number, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.55, `rgba(255,255,255,${a * 0.45})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  };
  // back light
  blob(size * (0.3 + r() * 0.4), size * (0.15 + r() * 0.2), size * 0.7, 0.35);
  // head + shoulders silhouette, lit from one side
  const hx = size * (0.44 + r() * 0.12);
  const hy = size * (0.36 + r() * 0.06);
  const side = r() > 0.5 ? 1 : -1;
  ctx.save();
  ctx.fillStyle = "#0a0a0a";
  ctx.beginPath();
  ctx.ellipse(hx, hy, size * 0.15, size * 0.19, 0, 0, Math.PI * 2);
  ctx.ellipse(hx, size * 1.02, size * 0.42, size * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.clip();
  blob(hx + side * size * 0.12, hy - size * 0.05, size * 0.32, 0.95);
  blob(hx + side * size * 0.2, size * 0.85, size * 0.45, 0.7);
  ctx.restore();
  // a few hot speckles
  for (let i = 0; i < 6; i++) blob(r() * size, r() * size, size * (0.04 + r() * 0.08), 0.5 * r());
  return c;
}

function proceduralCover(size: number, seed: number): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const ctx = c.getContext("2d")!;
  const r = rng(seed);
  const g = ctx.createLinearGradient(0, 0, size * r(), size);
  g.addColorStop(0, "#111");
  g.addColorStop(1, "#666");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const kind = Math.floor(r() * 3);
  ctx.fillStyle = "#fff";
  if (kind === 0) {
    ctx.beginPath();
    ctx.arc(size * (0.3 + r() * 0.4), size * (0.3 + r() * 0.4), size * (0.18 + r() * 0.15), 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 1) {
    for (let i = 0; i < 7; i++) {
      ctx.globalAlpha = 0.3 + r() * 0.7;
      ctx.fillRect(r() * size, 0, size * (0.02 + r() * 0.08), size);
    }
  } else {
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(size * r(), size);
    ctx.lineTo(size * 0.5, size * (0.1 + r() * 0.3));
    ctx.lineTo(size * (0.6 + r() * 0.4), size);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return c;
}

async function gradedImage(url: string | undefined, size: number, seedStr: string, portrait: boolean) {
  const seed = hashStr(seedStr);
  const img = url ? await loadImage(url) : null;
  const c = makeCanvas(size, size);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  if (img && img.naturalWidth) {
    const s = Math.max(size / img.naturalWidth, size / img.naturalHeight);
    const w = img.naturalWidth * s;
    const h = img.naturalHeight * s;
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  } else {
    ctx.drawImage(portrait ? proceduralPortrait(size, seed) : proceduralCover(size, seed), 0, 0);
  }
  grade(c, seed);
  return c;
}

/* ------------------------------------------------------------------ */
/* Static layers                                                       */
/* ------------------------------------------------------------------ */

function makeGrain(n: number, size: number): HTMLCanvasElement[] {
  return Array.from({ length: n }, (_, k) => {
    const c = makeCanvas(size, size);
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(size, size);
    const r = rng(0.137 * (k + 1));
    for (let i = 0; i < img.data.length; i += 4) {
      const v = (r() * 255) | 0;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  });
}

function makeBackground(): HTMLCanvasElement {
  const c = makeCanvas(W, H);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#05070F";
  ctx.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, r: number, color: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(5,7,15,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  glow(W / 2, H * 0.42, 950, "rgba(30,64,255,0.32)");
  glow(W * 0.2, H * 0.9, 700, "rgba(59,130,246,0.18)");
  glow(W * 0.85, H * 0.12, 600, "rgba(30,64,255,0.2)");
  // vignette
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.7)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  return c;
}

function makeStreaks(): HTMLCanvasElement {
  const c = makeCanvas(W, H);
  const ctx = c.getContext("2d")!;
  const r = rng(0.4242);
  let x = 0;
  while (x < W) {
    const w = 2 + Math.floor(r() * 7);
    const a = r() < 0.18 ? 0.05 + r() * 0.12 : r() * 0.03;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    const top = r() * 0.4;
    g.addColorStop(0, "rgba(156,200,255,0)");
    g.addColorStop(top + 0.1, `rgba(156,200,255,${a})`);
    g.addColorStop(Math.min(1, top + 0.55), `rgba(59,130,246,${a * 0.6})`);
    g.addColorStop(1, "rgba(59,130,246,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, w, H);
    x += w;
  }
  return c;
}

export async function loadAssets(data: WrappedData, fonts: Fonts): Promise<ReelAssets> {
  const fontsP = preloadFonts(fonts);
  const top = data.topArtists[0];
  const [artist, ...covers] = await Promise.all([
    gradedImage(top?.imageUrl, 900, top?.name || "artist", true),
    ...data.topTracks.slice(0, 5).map((t) => gradedImage(t.imageUrl, 240, `${t.name}|${t.artist}`, false)),
  ]);
  await fontsP;
  return {
    fonts,
    artist,
    covers,
    grain: makeGrain(3, 256),
    bg: makeBackground(),
    streaks: makeStreaks(),
    scratch: makeCanvas(W, H),
    bloom: makeCanvas(W / 8, H / 8),
  };
}
