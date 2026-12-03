"use client";

import { useEffect, useRef, useState } from "react";
import { exportReel, type ExportResult } from "@/lib/export";
import type { ReelAssets } from "@/lib/render/assets";
import type { WrappedData } from "@/lib/types";

type Props = { assets: ReelAssets; data: WrappedData; audio: AudioBuffer | null; disabled?: boolean };

export default function ExportPanel({ assets, data, audio, disabled }: Props) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [label, setLabel] = useState("");
  const [result, setResult] = useState<(ExportResult & { url: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => {
    if (result) URL.revokeObjectURL(result.url);
  }, [result]);

  // invalidate a finished file when inputs change
  useEffect(() => setResult(null), [assets, data, audio]);

  const filename = (ext: string) => `wrapped-reel-${data.year}.${ext}`;

  const triggerDownload = (url: string, name: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    setProgress(0);
    abort.current = new AbortController();
    try {
      const r = await exportReel(assets, data, audio, (p, l) => {
        setProgress(p);
        setLabel(l);
      }, abort.current.signal);
      const url = URL.createObjectURL(r.blob);
      setResult({ ...r, url });
      triggerDownload(url, filename(r.ext));
    } catch (e) {
      if ((e as Error).name === "AbortError") setError("Export cancelled.");
      else setError((e as Error).message || "Export failed.");
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  const share = async () => {
    if (!result) return;
    const file = new File([result.blob], filename(result.ext), { type: result.mime });
    try {
      await navigator.share({ files: [file], title: "My Wrapped Reel" });
    } catch {
      /* user cancelled */
    }
  };

  const canShare =
    typeof navigator !== "undefined" &&
    !!navigator.canShare &&
    !!result &&
    navigator.canShare({ files: [new File([result.blob], filename(result.ext), { type: result.mime })] });

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <button className="pill pill-primary" onClick={run} disabled={busy || disabled}>
          ⤓ Download MP4
        </button>
        {busy && (
          <button className="pill" onClick={() => abort.current?.abort()}>
            Cancel
          </button>
        )}
        {result && (
          <>
            <a className="pill" href={result.url} download={filename(result.ext)}>
              Save again ({(result.blob.size / 1024 / 1024).toFixed(1)} MB)
            </a>
            {canShare && (
              <button className="pill" onClick={share}>
                Share
              </button>
            )}
          </>
        )}
      </div>

      {(busy || progress > 0) && (
        <div className="w-full" aria-live="polite">
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-ice/15"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-cobalt via-electric to-ice shadow-[0_0_14px_#3b82f6] transition-[width] duration-150"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-ice/80">{busy ? label : result ? "Done — your download should start automatically." : label}</p>
        </div>
      )}
      {result?.note && <p className="text-xs text-ember">{result.note}</p>}
      {error && <p className="text-sm text-heat">{error}</p>}
    </div>
  );
}
