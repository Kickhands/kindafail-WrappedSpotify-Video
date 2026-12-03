"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DURATION, FPS, H, W, type ReelAssets } from "@/lib/render/assets";
import { SCENE_MARKERS, renderFrame } from "@/lib/render/scenes";
import type { WrappedData } from "@/lib/types";

type Props = { assets: ReelAssets; data: WrappedData; mix: AudioBuffer | null };

const fmt = (t: number) => `0:${String(Math.floor(t)).padStart(2, "0")}`;

/** Live preview: draws with the exact same renderFrame() used by the exporter. */
export default function PreviewPlayer({ assets, data, mix }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [muted, setMuted] = useState(false);

  const tRef = useRef(0);
  const clock = useRef<{ start: number; offset: number } | null>(null);
  const actx = useRef<AudioContext | null>(null);
  const src = useRef<AudioBufferSourceNode | null>(null);
  const gain = useRef<GainNode | null>(null);
  const lastFrame = useRef(-1);

  const draw = useCallback(
    (time: number, force = false) => {
      const c = canvasRef.current;
      if (!c) return;
      const f = Math.floor(time * FPS);
      if (!force && f === lastFrame.current) return;
      lastFrame.current = f;
      renderFrame(c.getContext("2d", { alpha: false })!, assets, data, time);
    },
    [assets, data],
  );

  const stopAudio = () => {
    try {
      src.current?.stop();
    } catch {
      /* already stopped */
    }
    src.current?.disconnect();
    src.current = null;
  };

  const startAudio = (from: number) => {
    stopAudio();
    if (!mix) return;
    if (!actx.current) {
      actx.current = new AudioContext();
      gain.current = actx.current.createGain();
      gain.current.connect(actx.current.destination);
    }
    const ac = actx.current;
    void ac.resume();
    gain.current!.gain.value = muted ? 0 : 1;
    const s = ac.createBufferSource();
    s.buffer = mix;
    s.connect(gain.current!);
    s.start(0, Math.min(from, mix.duration - 0.01));
    src.current = s;
  };

  const play = (from = tRef.current >= DURATION - 0.05 ? 0 : tRef.current) => {
    clock.current = { start: performance.now(), offset: from };
    startAudio(from);
    setPlaying(true);
  };

  const pause = () => {
    clock.current = null;
    stopAudio();
    setPlaying(false);
  };

  // animation loop
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      if (clock.current) {
        let now = clock.current.offset + (performance.now() - clock.current.start) / 1000;
        if (now >= DURATION) {
          // loop the preview
          now = 0;
          clock.current = { start: performance.now(), offset: 0 };
          startAudio(0);
        }
        tRef.current = now;
        setT(now);
        draw(now);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draw, mix]);

  // redraw on new data / assets
  useEffect(() => {
    draw(tRef.current, true);
  }, [draw]);

  // mix changed while playing → restart audio at the current time
  useEffect(() => {
    if (clock.current) startAudio(tRef.current);
    else stopAudio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mix]);

  useEffect(() => {
    if (gain.current) gain.current.gain.value = muted ? 0 : 1;
  }, [muted]);

  useEffect(
    () => () => {
      stopAudio();
      void actx.current?.close();
    },
    [],
  );

  const seek = (v: number) => {
    tRef.current = v;
    setT(v);
    draw(v, true);
    if (clock.current) {
      clock.current = { start: performance.now(), offset: v };
      startAudio(v);
    }
  };

  const pct = (t / DURATION) * 100;

  return (
    <div className="flex w-full min-w-0 flex-col items-center gap-4">
      <div
        className="relative w-full max-w-[360px] overflow-hidden rounded-2xl border border-ice/20 shadow-[0_0_60px_rgba(30,64,255,0.35)]"
        style={{ aspectRatio: `${W} / ${H}` }}
      >
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          className="h-full w-full cursor-pointer bg-ink"
          onClick={() => (playing ? pause() : play())}
          aria-label="Video preview. Click to play or pause."
        />
      </div>

      <div className="flex w-full max-w-[360px] flex-col gap-2">
        <div className="relative">
          <input
            type="range"
            className="scrub w-full"
            min={0}
            max={DURATION}
            step={1 / FPS}
            value={t}
            style={{ ["--p" as string]: `${pct}%` }}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="Scrub timeline"
          />
          <div className="pointer-events-none absolute inset-x-0 -bottom-2 h-2">
            {SCENE_MARKERS.slice(1).map((m) => (
              <span key={m} className="absolute top-0 h-1.5 w-px bg-ice/50" style={{ left: `${(m / DURATION) * 100}%` }} />
            ))}
          </div>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <button className="pill !px-4 !py-2 !text-[0.65rem] !tracking-[0.15em]" onClick={() => (playing ? pause() : play())}>
            {playing ? "❚❚ Pause" : "▶ Play"}
          </button>
          <span className="whitespace-nowrap font-wide text-[0.65rem] tracking-[0.15em] text-ice/80 tabular-nums">
            {fmt(t)} / {fmt(DURATION)}
          </span>
          <button className="pill !px-4 !py-2 !text-[0.65rem] !tracking-[0.15em]" onClick={() => setMuted((m) => !m)} disabled={!mix} aria-pressed={muted}>
            {muted || !mix ? "Sound off" : "Sound on"}
          </button>
        </div>
      </div>
    </div>
  );
}
