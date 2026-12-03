import { REEL_YEAR, argmax, dateStamp, makeFunStat } from "./stats";
import type { SpotifyWrappedPayload, WrappedData } from "./types";

/**
 * Quick mode → WrappedData. Spotify's API exposes no minutes or play counts, so minutes are an
 * estimate: the listening rate seen in recently-played, extrapolated over the days elapsed in the year.
 */
export function normalizeSpotify(p: SpotifyWrappedPayload, now = new Date()): WrappedData {
  const year = REEL_YEAR;

  let totalMinutes = 0;
  const hourPlays = new Array(24).fill(0);
  if (p.recent.length >= 2) {
    const times = p.recent.map((r) => new Date(r.playedAt).getTime()).sort((a, b) => a - b);
    const spanDays = Math.max(1, (times[times.length - 1] - times[0]) / 86_400_000);
    const ms = p.recent.reduce((s, r) => s + r.durationMs, 0);
    const perDay = ms / 60000 / spanDays;
    const start = new Date(year, 0, 1).getTime();
    const end = Math.min(now.getTime(), new Date(year, 11, 31, 23, 59).getTime());
    const daysElapsed = Math.max(1, (end - start) / 86_400_000);
    totalMinutes = Math.round(Math.min(perDay, 16 * 60) * daysElapsed);
    for (const r of p.recent) hourPlays[new Date(r.playedAt).getHours()]++;
  }
  if (!totalMinutes) {
    // Fallback: a modest guess from the top tracks so the scene still has something to count.
    totalMinutes = Math.round(p.topTracks.reduce((s, t) => s + t.durationMs, 0) / 60000) * 120;
  }

  const topHour = argmax(hourPlays);

  return {
    source: "spotify",
    year,
    isEstimate: true,
    displayName: p.displayName,
    totalMinutes,
    minutesLabel: "MINUTES LISTENED · EST.",
    topArtists: p.topArtists.slice(0, 5).map((a) => ({ name: a.name, imageUrl: a.imageUrl })),
    topTracks: p.topTracks.slice(0, 5).map((t) => ({ name: t.name, artist: t.artist, imageUrl: t.imageUrl })),
    uniqueArtists: null,
    topMonth: null,
    topHour,
    funStat: makeFunStat(topHour, null),
    dateStamp: dateStamp(year),
  };
}
