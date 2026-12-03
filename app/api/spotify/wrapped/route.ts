import { NextRequest, NextResponse } from "next/server";
import {
  ConfigError,
  Session,
  SpotifyApiError,
  clearSession,
  getConfig,
  readSession,
  refreshSession,
  spotifyGet,
  writeSession,
} from "@/lib/spotify-server";
import type { ApiError, ApiErrorCode, SpotifyWrappedPayload } from "@/lib/types";

export const dynamic = "force-dynamic";

type Img = { url: string; width?: number | null };
type Artist = { name: string; images?: Img[] };
type Track = { name: string; duration_ms: number; artists: { name: string }[]; album?: { images?: Img[] } };

function fail(status: number, error: ApiErrorCode, message: string, clear = false) {
  const res = NextResponse.json<ApiError>({ error, message }, { status });
  if (clear) clearSession(res);
  return res;
}

/** Pick an image at least `min` px wide (smallest such), and route it through our same-origin proxy. */
function pickImage(images: Img[] | undefined, min: number): string | undefined {
  if (!images?.length) return undefined;
  const sorted = [...images].sort((a, b) => (a.width || 0) - (b.width || 0));
  const img = sorted.find((i) => (i.width || 0) >= min) || sorted[sorted.length - 1];
  return `/api/image?u=${encodeURIComponent(img.url)}`;
}

export async function GET(req: NextRequest) {
  try {
    getConfig();
  } catch (e) {
    return fail(500, "config", e instanceof ConfigError ? e.message : "Server misconfigured");
  }

  let session: Session | null = readSession(req);
  if (!session) return fail(401, "not_logged_in", "Log in with Spotify first.");

  let refreshed = false;
  if (Date.now() > session.expiresAt) {
    try {
      session = await refreshSession(session);
      refreshed = true;
    } catch {
      return fail(401, "expired", "Your Spotify session expired. Please log in again.", true);
    }
  }

  const token = session.accessToken;
  try {
    const [artists, tracks, recent, me] = await Promise.all([
      spotifyGet<{ items: Artist[] }>("/me/top/artists?time_range=long_term&limit=10", token),
      spotifyGet<{ items: Track[] }>("/me/top/tracks?time_range=long_term&limit=10", token),
      spotifyGet<{ items: { played_at: string; track: Track }[] }>("/me/player/recently-played?limit=50", token).catch(
        () => ({ items: [] }),
      ),
      spotifyGet<{ display_name?: string }>("/me", token).catch(() => ({ display_name: undefined })),
    ]);

    const payload: SpotifyWrappedPayload = {
      displayName: me.display_name || undefined,
      topArtists: artists.items.map((a) => ({ name: a.name, imageUrl: pickImage(a.images, 600) })),
      topTracks: tracks.items.map((t) => ({
        name: t.name,
        artist: t.artists.map((a) => a.name).join(", "),
        imageUrl: pickImage(t.album?.images, 280),
        durationMs: t.duration_ms,
      })),
      recent: recent.items.map((r) => ({
        playedAt: r.played_at,
        durationMs: r.track?.duration_ms || 0,
        artist: r.track?.artists?.[0]?.name || "",
      })),
    };

    if (!payload.topArtists.length && !payload.topTracks.length) {
      return fail(404, "empty", "Spotify returned no top artists or tracks for this account yet. Listen a bit more, or try Accurate mode.");
    }

    const res = NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
    if (refreshed) writeSession(res, session);
    return res;
  } catch (e) {
    if (e instanceof SpotifyApiError) {
      if (e.status === 401) return fail(401, "expired", "Your Spotify session expired. Please log in again.", true);
      if (e.status === 403)
        return fail(
          403,
          "not_allowlisted",
          "Spotify refused access (403). This app is in Development Mode — the app owner must add your Spotify account email to the allowlist (max 5 users).",
        );
      if (e.status === 429) return fail(429, "rate_limited", "Spotify is rate-limiting requests. Wait a minute and retry.");
      return fail(502, "unknown", `Spotify API error ${e.status}: ${e.message}`);
    }
    return fail(500, "unknown", e instanceof Error ? e.message : "Unexpected error");
  }
}
