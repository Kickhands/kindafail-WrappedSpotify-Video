import { REEL_YEAR, argmax, dateStamp, makeFunStat } from "./stats";
import type { WrappedData } from "./types";

/**
 * Parses Spotify "Extended streaming history" JSON files entirely in the browser.
 * Also accepts the basic "StreamingHistory_music_*.json" account-data format.
 */

type ExtendedRow = {
  ts?: string;
  ms_played?: number;
  master_metadata_track_name?: string | null;
  master_metadata_album_artist_name?: string | null;
  spotify_track_uri?: string | null;
};
type BasicRow = { endTime?: string; msPlayed?: number; trackName?: string; artistName?: string };

type Play = { date: Date; ms: number; track: string; artist: string };

const MIN_MS = 30_000;

export class HistoryError extends Error {}

function toPlay(row: ExtendedRow & BasicRow): Play | null {
  if (row.ts !== undefined) {
    const track = row.master_metadata_track_name;
    const artist = row.master_metadata_album_artist_name;
    if (!track || !artist) return null; // podcasts / audiobooks / missing metadata
    return { date: new Date(row.ts), ms: row.ms_played || 0, track, artist };
  }
  if (row.endTime !== undefined && row.trackName && row.artistName) {
    // basic format: "2026-03-01 21:14" in UTC
    return { date: new Date(row.endTime.replace(" ", "T") + ":00Z"), ms: row.msPlayed || 0, track: row.trackName, artist: row.artistName };
  }
  return null;
}

export async function parseHistoryFiles(files: File[], year = REEL_YEAR): Promise<WrappedData> {
  const jsonFiles = files.filter((f) => f.name.toLowerCase().endsWith(".json"));
  if (!jsonFiles.length) {
    throw new HistoryError("No .json files found. Unzip your Spotify data export and drop the Streaming_History_Audio_*.json files.");
  }

  const plays: Play[] = [];
  let recognized = 0;
  for (const f of jsonFiles) {
    let rows: unknown;
    try {
      rows = JSON.parse(await f.text());
    } catch {
      throw new HistoryError(`"${f.name}" isn't valid JSON.`);
    }
    if (!Array.isArray(rows)) continue;
    for (const r of rows) {
      const p = toPlay(r as ExtendedRow & BasicRow);
      if (!p) continue;
      recognized++;
      if (p.ms < MIN_MS) continue;
      if (Number.isNaN(p.date.getTime()) || p.date.getFullYear() !== year) continue;
      plays.push(p);
    }
  }

  if (!recognized) {
    throw new HistoryError("These files don't look like Spotify streaming history. Look for Streaming_History_Audio_*.json in your export.");
  }
  if (!plays.length) {
    throw new HistoryError(`No music plays from ${year} (30s or longer) were found in these files.`);
  }

  let totalMs = 0;
  const trackCount = new Map<string, { name: string; artist: string; plays: number }>();
  const artistCount = new Map<string, number>();
  const monthMs = new Array(12).fill(0);
  const hourPlays = new Array(24).fill(0);

  for (const p of plays) {
    totalMs += p.ms;
    const key = `${p.track}\u0000${p.artist}`;
    const t = trackCount.get(key);
    if (t) t.plays++;
    else trackCount.set(key, { name: p.track, artist: p.artist, plays: 1 });
    artistCount.set(p.artist, (artistCount.get(p.artist) || 0) + 1);
    monthMs[p.date.getMonth()] += p.ms;
    hourPlays[p.date.getHours()]++;
  }

  const topTracks = [...trackCount.values()].sort((a, b) => b.plays - a.plays).slice(0, 5);
  const topArtists = [...artistCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, n]) => ({ name, plays: n }));
  const topMonth = argmax(monthMs);
  const topHour = argmax(hourPlays);

  return {
    source: "history",
    year,
    isEstimate: false,
    totalMinutes: Math.round(totalMs / 60000),
    minutesLabel: "MINUTES LISTENED",
    topArtists,
    topTracks,
    uniqueArtists: artistCount.size,
    topMonth,
    topHour,
    funStat: makeFunStat(topHour, topMonth),
    dateStamp: dateStamp(year),
  };
}
