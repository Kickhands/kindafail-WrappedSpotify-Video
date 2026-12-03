"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ExportPanel from "./ExportPanel";
import PreviewPlayer from "./PreviewPlayer";
import { DEFAULT_LOOP_URL, decodeAudio, renderMix } from "@/lib/audio";
import { canUseWebCodecs } from "@/lib/export";
import { HistoryError, parseHistoryFiles } from "@/lib/history";
import { normalizeSpotify } from "@/lib/normalize";
import { loadAssets, type Fonts, type ReelAssets } from "@/lib/render/assets";
import { sampleData } from "@/lib/sample";
import type { ApiError, ApiErrorCode, SpotifyWrappedPayload, WrappedData } from "@/lib/types";

type Mode = "quick" | "accurate";
type UiError = { code: ApiErrorCode | "history" | "browser" | "auth" | "denied" | "audio"; message: string };
type AudioChoice = "loop" | "custom" | "none";

const ERROR_TITLES: Record<string, string> = {
  not_logged_in: "Not logged in",
  expired: "Session expired",
  not_allowlisted: "You're not on this app's allowlist",
  empty: "Nothing to show yet",
  rate_limited: "Slow down",
  config: "Server not configured",
  history: "Couldn't read those files",
  browser: "Browser not supported",
  auth: "Spotify login failed",
  denied: "Login cancelled",
  audio: "Audio problem",
  unknown: "Something went wrong",
};

export default function App({ fonts, spotifyEnabled }: { fonts: Fonts; spotifyEnabled: boolean }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [data, setData] = useState<WrappedData | null>(null);
  const [assets, setAssets] = useState<ReelAssets | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const [audioChoice, setAudioChoice] = useState<AudioChoice>("loop");
  const [audioName, setAudioName] = useState<string | null>(null);
  const [rawAudio, setRawAudio] = useState<AudioBuffer | null>(null);
  const [mix, setMix] = useState<AudioBuffer | null>(null);
  const loopCache = useRef<AudioBuffer | null>(null);
  const reelRef = useRef<HTMLDivElement>(null);

  /* ---------- data loading ---------- */

  const loadReel = useCallback(
    async (d: WrappedData) => {
      setBusy("Loading fonts & artwork…");
      try {
        const a = await loadAssets(d, fonts);
        setData(d);
        setAssets(a);
        setError(null);
        requestAnimationFrame(() => reelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
      } catch (e) {
        setError({ code: "unknown", message: (e as Error).message });
      } finally {
        setBusy(null);
      }
    },
    [fonts],
  );

  const fetchSpotify = useCallback(async () => {
    setMode("quick");
    setError(null);
    setBusy("Fetching your Spotify data…");
    try {
      const res = await fetch("/api/spotify/wrapped", { cache: "no-store" });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as ApiError | null;
        if (j?.error === "not_logged_in") {
          window.location.href = "/api/auth/login";
          return;
        }
        setError({ code: j?.error || "unknown", message: j?.message || `Request failed (${res.status})` });
        setBusy(null);
        return;
      }
      const payload = (await res.json()) as SpotifyWrappedPayload;
      await loadReel(normalizeSpotify(payload));
    } catch {
      setError({ code: "unknown", message: "Network error while contacting the server." });
      setBusy(null);
    }
  }, [loadReel]);

  const onFiles = async (files: File[]) => {
    setMode("accurate");
    setError(null);
    setBusy(`Parsing ${files.length} file${files.length === 1 ? "" : "s"} locally…`);
    try {
      const d = await parseHistoryFiles(files);
      await loadReel(d);
    } catch (e) {
      setError({ code: e instanceof HistoryError ? "history" : "unknown", message: (e as Error).message });
      setBusy(null);
    }
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setData(null);
    setAssets(null);
    setMode(null);
  };

  // handle redirect back from Spotify
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const err = sp.get("error");
    const connected = sp.get("connected");
    if (err || connected) window.history.replaceState(null, "", window.location.pathname);
    if (err) {
      setMode("quick");
      setError({ code: (err as UiError["code"]) || "auth", message: sp.get("message") || "Spotify login failed." });
    } else if (connected) {
      void fetchSpotify();
    }
    if (!canUseWebCodecs()) {
      setWarning(
        typeof MediaRecorder === "undefined"
          ? "This browser can preview but can't export video. Use a recent Chrome, Edge or Safari to download."
          : "This browser lacks WebCodecs: export falls back to a realtime WebM recording.",
      );
    }
  }, [fetchSpotify]);

  /* ---------- audio ---------- */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (audioChoice === "none") {
          setRawAudio(null);
          return;
        }
        if (audioChoice === "loop") {
          loopCache.current ??= await decodeAudio(DEFAULT_LOOP_URL);
          if (!cancelled) setRawAudio(loopCache.current);
        }
      } catch (e) {
        if (!cancelled) setError({ code: "audio", message: (e as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [audioChoice]);

  useEffect(() => {
    let cancelled = false;
    if (!rawAudio) {
      setMix(null);
      return;
    }
    renderMix(rawAudio, 48000)
      .then((m) => !cancelled && setMix(m))
      .catch(() => !cancelled && setMix(null));
    return () => {
      cancelled = true;
    };
  }, [rawAudio]);

  const onAudioFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const buf = await decodeAudio(f);
      setAudioChoice("custom");
      setAudioName(f.name);
      setRawAudio(buf);
    } catch (e) {
      setError({ code: "audio", message: (e as Error).message });
    }
  };

  /* ---------- render ---------- */

  return (
    <main className="grain relative min-h-dvh overflow-x-hidden">
      {/* HERO */}
      <section className="relative isolate flex min-h-[78dvh] flex-col items-center justify-center px-5 pb-16 pt-20 text-center">
        <div className="hero-bg" aria-hidden>
          <svg className="hero-glitch h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden>
            <defs>
              <linearGradient id="hg" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#9CC8FF" stopOpacity="0" />
                <stop offset=".5" stopColor="#3B82F6" stopOpacity=".5" />
                <stop offset="1" stopColor="#1E40FF" stopOpacity="0" />
              </linearGradient>
            </defs>
            {Array.from({ length: 26 }, (_, i) => {
              const x = (i * 37) % 100;
              const w = 0.4 + ((i * 7) % 5) * 0.25;
              const y = ((i * 53) % 30) - 10;
              return (
                <rect key={i} x={x} y={y} width={w} height={70 + ((i * 11) % 30)} fill="url(#hg)" opacity={0.25 + ((i * 3) % 6) / 10}>
                  <animate attributeName="y" values={`${y};${y + 8};${y}`} dur={`${5 + (i % 7)}s`} repeatCount="indefinite" />
                </rect>
              );
            })}
          </svg>
        </div>

        <p className="wide-caps mb-8 text-[0.65rem] text-ice sm:text-xs">Wrapped Reel</p>
        <h1 className="flex flex-col items-center">
          <span className="glow-script text-3xl sm:text-5xl">Your Music</span>
          <span className="glow-title -mt-1 text-[4.3rem] leading-[0.9] tracking-tight [transform:scaleX(0.88)] sm:text-[9.5rem]">
            Wrapped
          </span>
          <span className="mt-3 flex w-full max-w-[34rem] items-baseline justify-between gap-3 px-1 sm:mt-4">
            <span className="glow-wide whitespace-nowrap text-sm sm:text-[1.7rem]">Spotify File</span>
            <span className="whitespace-nowrap font-wide text-[0.7rem] font-extrabold tracking-[0.15em] text-white sm:text-lg sm:tracking-[0.25em]">31.12.26</span>
          </span>
        </h1>
        <p className="mt-8 max-w-md text-balance text-sm text-ice/85 sm:text-base">
          Turn your listening into a 25-second vertical poster video — glitch glass, cobalt glow, rendered entirely in your
          browser.
        </p>

        {/* SOURCE PICKER */}
        <div className={`mt-10 grid w-full gap-4 text-left ${spotifyEnabled ? "max-w-3xl sm:grid-cols-2" : "max-w-md"}`}>
          {spotifyEnabled && (
          <div className={`panel p-5 ${mode === "quick" ? "ring-1 ring-electric" : ""}`}>
            <p className="wide-caps text-[0.6rem] text-ice">Quick mode</p>
            <h2 className="mt-2 font-serif text-2xl font-black">Log in with Spotify</h2>
            <p className="mt-2 text-sm text-white/70">
              Top artists & tracks + recent plays. <span className="text-ember">Estimate only</span> — Spotify&apos;s API has
              no minutes or play counts.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="pill pill-primary" onClick={fetchSpotify} disabled={!!busy}>
                Connect Spotify
              </button>
              {data?.source === "spotify" && (
                <button className="pill" onClick={logout}>
                  Log out
                </button>
              )}
            </div>
          </div>
          )}

          <HistoryDrop active={mode === "accurate"} disabled={!!busy} onFiles={onFiles} />
        </div>

        <button className="pill mt-6" onClick={() => { setMode(null); void loadReel(sampleData()); }} disabled={!!busy}>
          ✦ Try sample data
        </button>

        {busy && (
          <p className="mt-6 animate-pulse text-sm text-ice" aria-live="polite">
            {busy}
          </p>
        )}
        {error && <ErrorBox error={error} onRetry={error.code === "expired" || error.code === "auth" ? () => (window.location.href = "/api/auth/login") : undefined} />}
        {warning && <p className="mt-4 max-w-md text-xs text-ember">{warning}</p>}
      </section>

      {/* REEL */}
      {data && assets && (
        <section ref={reelRef} className="mx-auto grid max-w-5xl scroll-mt-6 grid-cols-1 gap-10 px-5 pb-24 md:grid-cols-[minmax(0,380px)_minmax(0,1fr)] md:items-start">
          <PreviewPlayer assets={assets} data={data} mix={audioChoice === "none" ? null : mix} />

          <div className="flex flex-col gap-8">
            <div>
              <p className="wide-caps text-[0.6rem] text-ice">Your reel</p>
              <h2 className="glow-title mt-2 text-5xl">Ready to roll</h2>
              <p className="mt-3 text-sm text-white/70">
                {data.source === "sample" && "Sample data — fictional artists, generated artwork."}
                {data.source === "history" && "Computed locally from your streaming history files. Nothing was uploaded."}
                {data.source === "spotify" && "Quick mode — minutes are an estimate based on your recent listening."}
              </p>
              <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
                <Stat k="Top artist" v={data.topArtists[0]?.name ?? "—"} />
                <Stat k="Top song" v={data.topTracks[0]?.name ?? "—"} />
                <Stat k={data.isEstimate ? "Minutes (est.)" : "Minutes"} v={data.totalMinutes.toLocaleString("en-US")} accent />
                <Stat k={data.funStat.title} v={data.funStat.value} />
              </dl>
            </div>

            <div>
              <p className="wide-caps mb-3 text-[0.6rem] text-ice">Soundtrack</p>
              <div className="flex flex-wrap gap-2">
                <button className={`pill ${audioChoice === "loop" ? "pill-active" : ""}`} onClick={() => setAudioChoice("loop")}>
                  Reel loop (CC0)
                </button>
                <label className={`pill ${audioChoice === "custom" ? "pill-active" : ""}`}>
                  {audioChoice === "custom" && audioName ? truncate(audioName, 18) : "Upload audio"}
                  <input type="file" accept="audio/*" className="sr-only" onChange={(e) => onAudioFile(e.target.files?.[0])} />
                </label>
                <button className={`pill ${audioChoice === "none" ? "pill-active" : ""}`} onClick={() => setAudioChoice("none")}>
                  Silent
                </button>
              </div>
              <p className="mt-2 text-xs text-white/50">Spotify songs can&apos;t be embedded. Only upload audio you have the rights to use.</p>
            </div>

            <div>
              <p className="wide-caps mb-3 text-[0.6rem] text-ice">Export · 1080×1920 · 30fps · 25s</p>
              <ExportPanel assets={assets} data={data} audio={audioChoice === "none" ? null : rawAudio} />
            </div>
          </div>
        </section>
      )}

      <footer className="border-t border-ice/10 px-5 py-8 text-center text-xs text-white/55">
        <p className="wide-caps text-[0.55rem] text-ice/80">Wrapped Reel</p>
        <p className="mt-3">Data from Spotify · Not affiliated with, endorsed or sponsored by Spotify.</p>
        <p className="mt-1">Accurate-mode files are processed in your browser and never uploaded. Video is rendered on your device.</p>
      </footer>
    </main>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

function Stat({ k, v, accent }: { k: string; v: string; accent?: boolean }) {
  return (
    <div className="panel !rounded-xl p-3">
      <dt className="font-wide text-[0.55rem] uppercase tracking-[0.3em] text-ice/80">{k}</dt>
      <dd className={`mt-1 truncate font-bold ${accent ? "text-ember" : ""}`}>{v}</dd>
    </div>
  );
}

function ErrorBox({ error, onRetry }: { error: UiError; onRetry?: () => void }) {
  return (
    <div role="alert" className="mt-6 w-full max-w-xl rounded-2xl border border-heat/50 bg-heat/10 p-4 text-left">
      <p className="font-wide text-xs font-extrabold uppercase tracking-[0.25em] text-heat">{ERROR_TITLES[error.code] ?? "Error"}</p>
      <p className="mt-1 text-sm text-white/85">{error.message}</p>
      {error.code === "not_allowlisted" && (
        <p className="mt-2 text-xs text-white/60">Meanwhile, Accurate mode or the sample data work for everyone.</p>
      )}
      {onRetry && (
        <button className="pill mt-3" onClick={onRetry}>
          Log in again
        </button>
      )}
    </div>
  );
}

function HistoryDrop({ active, disabled, onFiles }: { active: boolean; disabled: boolean; onFiles: (f: File[]) => void }) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={`panel block cursor-pointer p-5 transition ${active ? "ring-1 ring-electric" : ""} ${over ? "!border-ice shadow-[0_0_30px_rgba(59,130,246,0.5)]" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) onFiles([...e.dataTransfer.files]);
      }}
    >
      <p className="wide-caps text-[0.6rem] text-ice">Accurate mode</p>
      <h2 className="mt-2 font-serif text-2xl font-black">Drop your history</h2>
      <p className="mt-2 text-sm text-white/70">
        Drag your <span className="text-ice">Streaming_History_Audio_*.json</span> files here (Extended streaming history from
        Spotify&apos;s privacy page). Parsed in your browser, never uploaded.
      </p>
      <span className="pill mt-4">Choose files</span>
      <input
        type="file"
        multiple
        accept=".json,application/json"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => e.target.files && onFiles([...e.target.files])}
      />
    </label>
  );
}
