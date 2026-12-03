import type { WrappedData } from "../types";
import { DURATION, FPS, H, W, type ReelAssets } from "./assets";
import { COLORS, drawStrips, drawText, ellipsize, fitSize, type Ctx, type TextOpts } from "./draw";
import {
  clamp,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  easeOutExpo,
  hash,
  noise2,
  range,
  smoothstep,
} from "./math";

/**
 * The whole 25s reel is a pure function of time: renderFrame(ctx, assets, data, t).
 * The live preview and the MP4 export call exactly this.
 */

type Scene = { start: number; end: number; draw: (s: SceneCtx) => void };
type SceneCtx = { ctx: Ctx; A: ReelAssets; d: WrappedData; t: number; lt: number; vis: number; exit: number };

const XF = 0.45; // half-length of the cross-dissolve between scenes
const BOUNDARIES = [3, 7, 12, 18, 22];

const SCENES: Scene[] = [
  { start: 0, end: 3, draw: intro },
  { start: 3, end: 7, draw: minutes },
  { start: 7, end: 12, draw: topArtist },
  { start: 12, end: 18, draw: topSongs },
  { start: 18, end: 22, draw: funStat },
  { start: 22, end: DURATION, draw: summary },
];

export const SCENE_MARKERS = SCENES.map((s) => s.start);

export function renderFrame(ctx: Ctx, A: ReelAssets, d: WrappedData, tIn: number) {
  const t = clamp(tIn, 0, DURATION - 1 / FPS);
  const frame = Math.floor(t * FPS);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  background(ctx, A, t);

  for (const s of SCENES) {
    const fin = s.start === 0 ? 1 : smoothstep(s.start - XF, s.start + XF, t);
    const fout = s.end >= DURATION ? 1 : 1 - smoothstep(s.end - XF, s.end + XF, t);
    const vis = Math.min(fin, fout);
    if (vis <= 0.001) continue;
    ctx.save();
    // exit drift: scene slides up a touch while dissolving; entry rises from below
    const exit = 1 - fout;
    const enter = 1 - fin;
    ctx.translate(0, -exit * 70 + enter * 50);
    s.draw({ ctx, A, d, t, lt: t - s.start, vis, exit });
    ctx.restore();
  }

  posterChrome(ctx, A, d, t);

  // Frame-level shower-glass glitch that peaks on every scene change → no hard cuts.
  let bump = 0;
  for (const b of BOUNDARIES) bump = Math.max(bump, 1 - Math.abs(t - b) / 0.55);
  bump = clamp(bump) ** 2;
  const g = bump * 0.9 + 0.06;
  const sctx = A.scratch.getContext("2d")!;
  sctx.globalCompositeOperation = "copy";
  sctx.drawImage(ctx.canvas, 0, 0);
  sctx.globalCompositeOperation = "source-over";
  drawStrips(ctx, A.scratch, 0, 0, W, H, t, {
    intensity: g,
    amp: 22 + bump * 40,
    drip: 0,
    stripMin: 4,
    stripMax: 9,
    seed: 0.77,
  });

  bloom(ctx, A);
  grain(ctx, A, frame);

  // fade from black at the very start, and a soft settle on the last frames
  const fadeIn = 1 - smoothstep(0, 0.35, t);
  if (fadeIn > 0) {
    ctx.globalAlpha = fadeIn;
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Persistent layers                                                   */
/* ------------------------------------------------------------------ */

function background(ctx: Ctx, A: ReelAssets, t: number) {
  ctx.drawImage(A.bg, 0, 0);
  // drifting cobalt glow
  const gx = W / 2 + Math.sin(t * 0.35) * 220;
  const gy = H * 0.45 + Math.cos(t * 0.27) * 260;
  const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, 760);
  g.addColorStop(0, "rgba(30,64,255,0.22)");
  g.addColorStop(1, "rgba(30,64,255,0)");
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // vertical light streaks, sliding slowly
  ctx.globalAlpha = 0.85;
  const off = (t * 9) % W;
  ctx.drawImage(A.streaks, -off, Math.sin(t * 0.6) * 30);
  ctx.drawImage(A.streaks, W - off, Math.sin(t * 0.6) * 30);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

function posterChrome(ctx: Ctx, A: ReelAssets, d: WrappedData, t: number) {
  const f = A.fonts;
  const a = smoothstep(0.3, 1.2, t) * 0.8;
  drawText(ctx, "WRAPPED REEL", W / 2, 128, {
    family: f.wide, weight: 800, size: 24, tracking: 0.6, alpha: a, glowStrength: 0.8,
  });
  ctx.save();
  ctx.globalAlpha = a * 0.5;
  ctx.fillStyle = COLORS.ice;
  ctx.fillRect(W / 2 - 40, 150, 80, 2);
  ctx.restore();
  const idx = SCENES.findIndex((s) => t < s.end) + 1;
  drawText(ctx, `${String(idx).padStart(2, "0")} / 06`, 90, 1846, {
    family: f.sans, weight: 700, size: 22, align: "left", alpha: a * 0.75, glow: null, tracking: 0.2,
  });
  drawText(ctx, "DATA FROM SPOTIFY", W / 2, 1846, {
    family: f.sans, weight: 700, size: 22, alpha: a * 0.75, glow: null, tracking: 0.2,
  });
  drawText(ctx, d.dateStamp, W - 90, 1846, {
    family: f.sans, weight: 700, size: 22, align: "right", alpha: a * 0.75, glow: null, tracking: 0.2,
  });
}

function bloom(ctx: Ctx, A: ReelAssets) {
  const b = A.bloom.getContext("2d")!;
  b.globalCompositeOperation = "copy";
  b.imageSmoothingQuality = "low";
  b.drawImage(ctx.canvas, 0, 0, A.bloom.width, A.bloom.height);
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = 0.3;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(A.bloom, 0, 0, W, H);
  ctx.restore();
}

function grain(ctx: Ctx, A: ReelAssets, frame: number) {
  const tile = A.grain[frame % A.grain.length];
  const pat = ctx.createPattern(tile, "repeat");
  if (!pat) return;
  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  ctx.globalAlpha = 0.11;
  ctx.translate(-((frame * 37) % 256), -((frame * 91) % 256));
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, W + 256, H + 256);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function title(ctx: Ctx, A: ReelAssets, text: string, y: number, size: number, maxW: number, extra: Partial<TextOpts> = {}) {
  const o: TextOpts = { family: A.fonts.serif, weight: 900, size, scaleX: 0.84, glowStrength: 1.2, aberration: 3, ...extra };
  o.size = fitSize(ctx, text, o, maxW);
  drawText(ctx, text, W / 2, y, o);
  return o.size;
}

function wide(ctx: Ctx, A: ReelAssets, text: string, x: number, y: number, size: number, extra: Partial<TextOpts> = {}) {
  drawText(ctx, text, x, y, { family: A.fonts.wide, weight: 800, size, tracking: 0.45, glowStrength: 0.9, ...extra });
}

function flicker(t: number, settle: number, seed: number): number {
  // binary-ish neon flicker that calms down after `settle` seconds
  if (t > settle) return 0.93 + 0.07 * hash(Math.floor(t * 30) + seed);
  const k = hash(Math.floor(t * 30) * 7.31 + seed);
  return k > 1 - t / settle ? 1 : 0.08 + k * 0.2;
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/* ------------------------------------------------------------------ */
/* Scenes                                                              */
/* ------------------------------------------------------------------ */

function intro({ ctx, A, d, lt, vis }: SceneCtx) {
  // Poster layout: title block in the top third, glass-stripped image in the middle, bold footer copy.
  // #1 artist behind the title, dripping through the shower-glass strips
  drawStrips(ctx, A.artist, 90, 600, 900, 900, lt + 100, {
    intensity: 0.9, alpha: 0.6 * vis, seed: 0.31, amp: 60, reveal: range(lt, 0.2, 1.8), drip: 1.4,
  });

  const fl = flicker(lt, 1.1, 3);
  const scale = 1.06 - 0.06 * easeOutCubic(range(lt, 0, 1.6));
  ctx.save();
  ctx.translate(W / 2, 480);
  ctx.scale(scale, scale);
  ctx.translate(-W / 2, -480);
  drawText(ctx, "Your Music", W / 2, 330, {
    family: A.fonts.serif, weight: 700, italic: true, size: 92, glowStrength: 1, alpha: vis * flicker(lt + 0.2, 0.9, 5),
  });
  title(ctx, A, "Wrapped", 570, 300, 960, { alpha: vis * fl, glowStrength: 1.6, aberration: 5, scaleX: 0.88 });
  const line = smoothstep(0.6, 1.3, lt) * vis;
  const so: TextOpts = { family: A.fonts.wide, weight: 800, size: 58, align: "left", tracking: 0.3, glowStrength: 1.2, aberration: 2 };
  so.size = fitSize(ctx, "SPOTIFY FILE", so, 560);
  drawText(ctx, "SPOTIFY FILE", 96, 690, { ...so, alpha: line });
  drawText(ctx, d.dateStamp, W - 96, 690, {
    family: A.fonts.wide, weight: 800, size: 34, align: "right", tracking: 0.14, alpha: line, glowStrength: 0.7,
  });
  ctx.restore();

  // footer copy, poster style
  const sub = smoothstep(1.3, 2.0, lt) * vis;
  const fo: TextOpts = { family: A.fonts.sans, weight: 800, size: 64, align: "right", glowStrength: 0.4 };
  drawText(ctx, "Press play,", 540, 1600, { ...fo, alpha: sub });
  drawText(ctx, "no skips", 540, 1672, { ...fo, alpha: sub });
  drawText(ctx, "!", 556, 1672, {
    family: A.fonts.serif, weight: 900, italic: true, size: 150, align: "left", color: COLORS.heat, glow: COLORS.heat, glowStrength: 0.8, alpha: sub,
  });
  const info: TextOpts = { family: A.fonts.sans, weight: 700, size: 28, align: "left", glow: null };
  drawText(ctx, "Your top artists, songs", 640, 1590, { ...info, alpha: sub });
  drawText(ctx, "and minutes — straight", 640, 1628, { ...info, alpha: sub });
  drawText(ctx, "from your Spotify file", 640, 1666, { ...info, alpha: sub });
  if (d.displayName) {
    drawText(ctx, `FOR ${d.displayName.toUpperCase()}`, W / 2, 1760, {
      family: A.fonts.sans, weight: 700, size: 26, alpha: sub * 0.8, tracking: 0.2, glow: null, color: COLORS.ice,
    });
  }
}

function minutes({ ctx, A, d, lt, vis }: SceneCtx) {
  const p = easeOutExpo(range(lt, 0.15, 2.6));
  const value = d.totalMinutes * p;
  const counting = p < 0.999;
  const jx = counting ? (hash(Math.floor(lt * 30)) - 0.5) * 8 : 0;

  // spectrum bars that rise with the count
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const n = 54;
  const bw = (W - 180) / n;
  for (let i = 0; i < n; i++) {
    const h = (0.25 + 0.75 * (noise2(i * 0.25, lt * 1.4) * 0.5 + 0.5)) * 420 * (0.2 + 0.8 * p);
    const g = ctx.createLinearGradient(0, 1720 - h, 0, 1720);
    g.addColorStop(0, "rgba(156,200,255,0)");
    g.addColorStop(1, i % 9 === 4 ? "rgba(255,74,46,0.55)" : "rgba(30,64,255,0.55)");
    ctx.globalAlpha = vis;
    ctx.fillStyle = g;
    ctx.fillRect(90 + i * bw, 1720 - h, bw - 5, h);
  }
  ctx.restore();

  wide(ctx, A, "YOU SPENT", W / 2, 640, 34, { alpha: vis * smoothstep(0, 0.5, lt) });
  ctx.save();
  ctx.translate(jx, 0);
  title(ctx, A, fmt(value), 1010, 330, 940, { alpha: vis, aberration: counting ? 7 : 3, glowStrength: 1.5 });
  ctx.restore();
  wide(ctx, A, d.minutesLabel, W / 2, 1130, 40, { alpha: vis * smoothstep(0.3, 0.9, lt), tracking: 0.35 });

  const days = d.totalMinutes / 60 / 24;
  const line = days >= 1 ? `≈ ${days.toFixed(1)} DAYS OF NONSTOP SOUND` : `≈ ${fmt(d.totalMinutes / 60)} HOURS OF SOUND`;
  drawText(ctx, line, W / 2, 1240, {
    family: A.fonts.sans, weight: 800, size: 38, color: COLORS.ember, glow: COLORS.heat, glowStrength: 0.6,
    alpha: vis * smoothstep(2.0, 2.6, lt), tracking: 0.08,
  });
  if (d.isEstimate) {
    drawText(ctx, "ESTIMATE · BASED ON RECENT LISTENING", W / 2, 1310, {
      family: A.fonts.sans, weight: 700, size: 24, color: COLORS.ice, glow: null, alpha: vis * 0.7 * smoothstep(2.2, 2.8, lt), tracking: 0.2,
    });
  }
}

function topArtist({ ctx, A, d, lt, vis }: SceneCtx) {
  const artist = d.topArtists[0];
  wide(ctx, A, "YOUR TOP ARTIST", W / 2, 300, 34, { alpha: vis * smoothstep(0, 0.5, lt) });
  title(ctx, A, "Nº 1", 440, 130, 600, { alpha: vis, glowStrength: 1 });

  const reveal = range(lt, 0.05, 1.5);
  const settle = easeOutCubic(range(lt, 0.4, 2.2));
  // glitch bursts after it settles
  const burst = Math.max(0, noise2(lt * 1.7, 4.2)) ** 3 * 2.4;
  const intensity = 1.1 - settle * 0.75 + burst;
  const zoom = 1 + 0.06 * easeInOutCubic(range(lt, 0, 5));
  const size = 880 * zoom;
  drawStrips(ctx, A.artist, (W - size) / 2, 520 - (size - 880) / 2, size, size, lt, {
    intensity, reveal, alpha: vis, seed: 0.12, drip: 1.2,
  });

  const name = (artist?.name || "UNKNOWN").toUpperCase();
  const nameOpts: TextOpts = { family: A.fonts.wide, weight: 800, size: 104, tracking: 0.16, glowStrength: 1.2, aberration: 3 };
  nameOpts.size = fitSize(ctx, name, nameOpts, 940);
  const ny = 1560 + 40 * (1 - easeOutCubic(range(lt, 1.0, 1.8)));
  drawText(ctx, name, W / 2, ny, { ...nameOpts, alpha: vis * smoothstep(1.0, 1.6, lt) });

  const sub = artist?.plays
    ? `${fmt(artist.plays)} PLAYS THIS YEAR`
    : d.topArtists[1]
      ? `THEN ${d.topArtists.slice(1, 3).map((a) => a.name.toUpperCase()).join(" · ")}`
      : "";
  const so: TextOpts = { family: A.fonts.sans, weight: 700, size: 30, tracking: 0.18, glow: null, color: COLORS.ice };
  drawText(ctx, ellipsize(ctx, sub, so, 900), W / 2, 1660, { ...so, alpha: vis * smoothstep(1.5, 2.1, lt) });
}

function topSongs({ ctx, A, d, lt, vis }: SceneCtx) {
  title(ctx, A, "TOP SONGS", 420, 170, 900, { alpha: vis * smoothstep(0, 0.4, lt) });

  const tracks = d.topTracks.slice(0, 5);
  tracks.forEach((tr, i) => {
    const start = 0.45 + i * 0.55;
    const p = range(lt, start, start + 0.7);
    if (p <= 0) return;
    const y0 = 560 + i * 232;
    const y = y0 - (1 - easeOutBack(p)) * 140;
    const a = vis * clamp(p * 1.6);

    const num = String(i + 1).padStart(2, "0");
    drawText(ctx, num, 150, y + 150, {
      family: A.fonts.serif, weight: 900, size: 120, scaleX: 0.84, alpha: a,
      color: i === 0 ? COLORS.ember : COLORS.white, glow: i === 0 ? COLORS.heat : COLORS.blue, glowStrength: 1, aberration: 2,
    });

    const cover = A.covers[i];
    if (cover) {
      drawStrips(ctx, cover, 245, y + 18, 180, 180, lt + i * 3, {
        intensity: 0.35 + (1 - p) * 1.2, alpha: a, seed: 0.5 + i * 0.07, amp: 14, stripMin: 3, stripMax: 5, drip: 0.6,
      });
    }

    const to: TextOpts = { family: A.fonts.sans, weight: 800, size: 50, align: "left", glowStrength: 0.5 };
    drawText(ctx, ellipsize(ctx, tr.name, to, 560), 460, y + 100, { ...to, alpha: a });
    const ao: TextOpts = { family: A.fonts.wide, weight: 800, size: 24, align: "left", tracking: 0.22, color: COLORS.ice, glow: null };
    const meta = tr.plays ? `${tr.artist.toUpperCase()} · ${tr.plays} PLAYS` : tr.artist.toUpperCase();
    drawText(ctx, ellipsize(ctx, meta, ao, 560), 462, y + 150, { ...ao, alpha: a * 0.9 });
  });

  if (!tracks.length) {
    drawText(ctx, "NO TRACKS FOUND", W / 2, 1000, { family: A.fonts.sans, size: 40, alpha: vis });
  }
}

function funStat({ ctx, A, d, lt, vis }: SceneCtx) {
  const fs = d.funStat;
  wide(ctx, A, "YOUR LISTENING PERSONA", W / 2, 560, 30, { alpha: vis * smoothstep(0, 0.5, lt) });
  title(ctx, A, fs.title, 860, 230, 950, { alpha: vis * flicker(lt, 0.8, 21), glowStrength: 1.5 });
  const vo: TextOpts = {
    family: A.fonts.wide, weight: 800, size: 110, tracking: 0.12, color: COLORS.heat, glow: COLORS.heat, glowStrength: 1, aberration: 3,
  };
  const val = `— ${fs.value}`;
  vo.size = fitSize(ctx, val, vo, 940);
  drawText(ctx, val, W / 2, 1060 + 30 * (1 - easeOutCubic(range(lt, 0.5, 1.1))), { ...vo, alpha: vis * smoothstep(0.5, 0.9, lt) });
  drawText(ctx, fs.caption, W / 2, 1180, {
    family: A.fonts.sans, weight: 700, size: 32, tracking: 0.18, glow: null, color: COLORS.ice, alpha: vis * smoothstep(0.9, 1.4, lt),
  });

  // 24h dial with the hot hour lit up
  const cx = W / 2;
  const cy = 1490;
  const R = 190;
  const prog = easeOutCubic(range(lt, 0.6, 2.0));
  ctx.save();
  ctx.lineCap = "round";
  for (let h = 0; h < 24; h++) {
    if (h / 24 > prog) break;
    const ang = (h / 24) * Math.PI * 2 - Math.PI / 2;
    const hot = d.topHour === h;
    const len = hot ? 70 : h % 6 === 0 ? 34 : 20;
    ctx.strokeStyle = hot ? COLORS.heat : COLORS.ice;
    ctx.lineWidth = hot ? 10 : 4;
    ctx.globalAlpha = vis * (hot ? 1 : 0.55);
    ctx.shadowColor = hot ? COLORS.heat : COLORS.blue;
    ctx.shadowBlur = hot ? 30 : 12;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * (R - len), cy + Math.sin(ang) * (R - len));
    ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
    ctx.stroke();
  }
  ctx.restore();
  if (d.uniqueArtists) {
    drawText(ctx, `${fmt(d.uniqueArtists)} ARTISTS DISCOVERED`, W / 2, 1500, {
      family: A.fonts.sans, weight: 800, size: 26, tracking: 0.15, glow: null, alpha: vis * smoothstep(1.4, 2, lt),
    });
  }
}

function summary({ ctx, A, d, lt, vis }: SceneCtx) {
  const st = (k: number) => vis * smoothstep(0.1 + k * 0.18, 0.5 + k * 0.18, lt);

  // poster frame
  ctx.save();
  ctx.globalAlpha = st(0) * 0.9;
  ctx.strokeStyle = COLORS.blue;
  ctx.lineWidth = 3;
  ctx.shadowColor = COLORS.cobalt;
  ctx.shadowBlur = 24;
  ctx.strokeRect(60, 60, W - 120, H - 120);
  ctx.restore();

  drawStrips(ctx, A.artist, 240, 440, 600, 600, lt + 50, { intensity: 0.3, alpha: st(1), seed: 0.12, amp: 30, reveal: range(lt, 0.1, 1.1) });

  drawText(ctx, "Your Music", W / 2, 245, {
    family: A.fonts.serif, weight: 700, italic: true, size: 56, glowStrength: 0.9, alpha: st(0),
  });
  title(ctx, A, "Wrapped", 410, 180, 820, { alpha: st(0), scaleX: 0.88 });

  const rows: [string, string, string?][] = [
    ["TOP ARTIST", d.topArtists[0]?.name ?? "—"],
    ["TOP SONG", d.topTracks[0]?.name ?? "—"],
    [d.isEstimate ? "MINUTES (EST.)" : "MINUTES LISTENED", fmt(d.totalMinutes), COLORS.ember],
  ];
  rows.forEach(([label, value, color], i) => {
    const y = 1150 + i * 160;
    const a = st(2 + i);
    wide(ctx, A, label, W / 2, y, 24, { alpha: a, color: COLORS.ice, glow: null, tracking: 0.5 });
    const vo: TextOpts = { family: A.fonts.sans, weight: 800, size: 64, glowStrength: 0.7, color: color ?? COLORS.white, glow: color ? COLORS.heat : COLORS.blue };
    vo.size = fitSize(ctx, value, vo, 880);
    drawText(ctx, ellipsize(ctx, value, vo, 880), W / 2, y + 74, { ...vo, alpha: a });
  });

  title(ctx, A, d.dateStamp, 1730, 70, 400, { alpha: st(5), scaleX: 0.9, glowStrength: 0.9, aberration: 2 });
}
