import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { renderMix } from "./audio";
import { DURATION, FPS, H, TOTAL_FRAMES, W, makeCanvas, type ReelAssets } from "./render/assets";
import { renderFrame } from "./render/scenes";
import type { WrappedData } from "./types";

export type ExportResult = { blob: Blob; mime: string; ext: "mp4" | "webm"; note?: string };
export type Progress = (p: number, label: string) => void;

// ~4 Mbps video + 128 kbps audio over 25 s ≈ 13 MB → under the 15 MB target.
const VIDEO_BITRATE = 4_000_000;
const AUDIO_BITRATE = 128_000;

export class UnsupportedBrowserError extends Error {}

export function canUseWebCodecs(): boolean {
  return typeof window !== "undefined" && "VideoEncoder" in window && "VideoFrame" in window;
}

async function pickVideoConfig(): Promise<VideoEncoderConfig | null> {
  const codecs = ["avc1.640028", "avc1.4d0028", "avc1.42E028", "avc1.640033"];
  for (const codec of codecs) {
    for (const hardwareAcceleration of ["prefer-hardware", "no-preference"] as const) {
      const cfg: VideoEncoderConfig = {
        codec, width: W, height: H, bitrate: VIDEO_BITRATE, framerate: FPS,
        hardwareAcceleration, latencyMode: "quality", avc: { format: "avc" },
      };
      try {
        const r = await VideoEncoder.isConfigSupported(cfg);
        if (r.supported) return cfg;
      } catch {
        /* try next */
      }
    }
  }
  return null;
}

async function pickAudioConfig(): Promise<{ cfg: AudioEncoderConfig; muxCodec: "aac" | "opus" } | null> {
  if (!("AudioEncoder" in window)) return null;
  const options: { cfg: AudioEncoderConfig; muxCodec: "aac" | "opus" }[] = [
    { cfg: { codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: AUDIO_BITRATE }, muxCodec: "aac" },
    { cfg: { codec: "mp4a.40.2", sampleRate: 44100, numberOfChannels: 2, bitrate: AUDIO_BITRATE }, muxCodec: "aac" },
    { cfg: { codec: "opus", sampleRate: 48000, numberOfChannels: 2, bitrate: AUDIO_BITRATE }, muxCodec: "opus" },
  ];
  for (const o of options) {
    try {
      if ((await AudioEncoder.isConfigSupported(o.cfg)).supported) return o;
    } catch {
      /* next */
    }
  }
  return null;
}

// MessageChannel yields aren't clamped like setTimeout (which is throttled to ≥1s in background tabs).
const yieldToBrowser = () =>
  new Promise<void>((r) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => r();
    ch.port2.postMessage(null);
  });

async function waitForQueue(enc: VideoEncoder, max: number) {
  while (enc.encodeQueueSize > max) {
    if ("ondequeue" in enc) {
      await new Promise<void>((r) => {
        const done = () => r();
        enc.addEventListener("dequeue", done, { once: true });
        setTimeout(done, 50); // safety net
      });
    } else {
      await new Promise((r) => setTimeout(r, 2));
    }
  }
}

/** WebCodecs → MP4 (H.264 + AAC/Opus). Renders as fast as the encoder allows (usually faster than realtime). */
async function exportWebCodecs(
  assets: ReelAssets,
  data: WrappedData,
  audio: AudioBuffer | null,
  onProgress: Progress,
  signal?: AbortSignal,
): Promise<ExportResult> {
  const vcfg = await pickVideoConfig();
  if (!vcfg) throw new UnsupportedBrowserError("No H.264 encoder available");
  const acfg = audio ? await pickAudioConfig() : null;

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width: W, height: H, frameRate: FPS },
    audio: acfg ? { codec: acfg.muxCodec, numberOfChannels: 2, sampleRate: acfg.cfg.sampleRate } : undefined,
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });

  let encError: Error | null = null;
  const venc = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (encError = e as Error),
  });
  venc.configure(vcfg);

  // audio first (fast): mix to exactly 25 s, then encode in 1024-frame chunks
  if (audio && acfg) {
    onProgress(0, "Mixing audio…");
    const mix = await renderMix(audio, acfg.cfg.sampleRate);
    const aenc = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => (encError = e as Error),
    });
    aenc.configure(acfg.cfg);
    const sr = acfg.cfg.sampleRate;
    const L = mix.getChannelData(0);
    const R = mix.getChannelData(1);
    const CH = 1024 * 4;
    for (let i = 0; i < mix.length; i += CH) {
      const n = Math.min(CH, mix.length - i);
      const planar = new Float32Array(n * 2);
      planar.set(L.subarray(i, i + n), 0);
      planar.set(R.subarray(i, i + n), n);
      const ad = new AudioData({
        format: "f32-planar", sampleRate: sr, numberOfFrames: n, numberOfChannels: 2,
        timestamp: Math.round((i / sr) * 1e6), data: planar,
      });
      aenc.encode(ad);
      ad.close();
    }
    await aenc.flush();
    aenc.close();
  }

  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const frameDur = 1e6 / FPS;
  const t0 = performance.now();

  for (let i = 0; i < TOTAL_FRAMES; i++) {
    if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
    if (encError) throw encError;
    renderFrame(ctx, assets, data, i / FPS);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * frameDur), duration: Math.round(frameDur) });
    venc.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
    frame.close();
    await waitForQueue(venc, 6);
    if (i % 2 === 0) {
      const elapsed = (performance.now() - t0) / 1000;
      const speed = (i + 1) / FPS / Math.max(0.001, elapsed);
      onProgress((i + 1) / TOTAL_FRAMES, `Rendering frame ${i + 1}/${TOTAL_FRAMES} · ${speed.toFixed(1)}× realtime`);
      await yieldToBrowser();
    }
  }
  onProgress(1, "Finalizing MP4…");
  await venc.flush();
  venc.close();
  if (encError) throw encError;
  muxer.finalize();
  const blob = new Blob([muxer.target.buffer], { type: "video/mp4" });
  return {
    blob, mime: "video/mp4", ext: "mp4",
    note: audio && !acfg ? "Your browser can't encode audio in MP4, so this file is silent." : undefined,
  };
}

/** Fallback: realtime capture with MediaRecorder (WebM). */
async function exportMediaRecorder(
  assets: ReelAssets,
  data: WrappedData,
  audio: AudioBuffer | null,
  onProgress: Progress,
  signal?: AbortSignal,
): Promise<ExportResult> {
  if (typeof MediaRecorder === "undefined") {
    throw new UnsupportedBrowserError(
      "This browser supports neither WebCodecs nor MediaRecorder, so it can't export video. Try a recent Chrome, Edge or Safari.",
    );
  }
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext("2d")!;
  renderFrame(ctx, assets, data, 0);
  const stream = (canvas as HTMLCanvasElement).captureStream(FPS);

  let actx: AudioContext | null = null;
  if (audio) {
    actx = new AudioContext();
    const mix = await renderMix(audio, actx.sampleRate);
    const src = actx.createBufferSource();
    src.buffer = mix;
    const dest = actx.createMediaStreamDestination();
    src.connect(dest);
    dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
    src.start(actx.currentTime + 0.05);
  }

  const types = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) || "";
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: VIDEO_BITRATE, audioBitsPerSecond: AUDIO_BITRATE });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start(500);

  const start = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      if (signal?.aborted || t >= DURATION) return resolve();
      renderFrame(ctx, assets, data, t);
      onProgress(t / DURATION, "Recording in realtime (fallback mode)…");
      requestAnimationFrame(tick);
    };
    tick();
  });
  rec.stop();
  await done;
  stream.getTracks().forEach((t) => t.stop());
  await actx?.close();
  if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
  const type = rec.mimeType || "video/webm";
  const isMp4 = type.startsWith("video/mp4");
  return {
    blob: new Blob(chunks, { type }),
    mime: type,
    ext: isMp4 ? "mp4" : "webm",
    note: isMp4 ? undefined : "Your browser lacks WebCodecs H.264, so this is a WebM file recorded in realtime.",
  };
}

export async function exportReel(
  assets: ReelAssets,
  data: WrappedData,
  audio: AudioBuffer | null,
  onProgress: Progress,
  signal?: AbortSignal,
): Promise<ExportResult> {
  if (canUseWebCodecs()) {
    try {
      return await exportWebCodecs(assets, data, audio, onProgress, signal);
    } catch (e) {
      if (!(e instanceof UnsupportedBrowserError)) throw e;
    }
  }
  return exportMediaRecorder(assets, data, audio, onProgress, signal);
}
