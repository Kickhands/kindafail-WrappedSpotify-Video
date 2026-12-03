/** One normalized shape for every data source. The video code only ever sees this. */
export type WrappedArtist = {
  name: string;
  imageUrl?: string; // same-origin (proxied) URL, or undefined → procedural art
  plays?: number;
};

export type WrappedTrack = {
  name: string;
  artist: string;
  imageUrl?: string;
  plays?: number;
};

export type FunStat = {
  title: string; // "NIGHT OWL"
  value: string; // "1 AM"
  caption: string; // "MOST PLAYS HAPPEN AT 1 AM"
};

export type WrappedSource = "spotify" | "history" | "sample";

export type WrappedData = {
  source: WrappedSource;
  year: number;
  isEstimate: boolean;
  displayName?: string;
  totalMinutes: number;
  minutesLabel: string;
  topArtists: WrappedArtist[]; // up to 5
  topTracks: WrappedTrack[]; // up to 5
  uniqueArtists: number | null;
  topMonth: number | null; // 0–11
  topHour: number | null; // 0–23 local
  funStat: FunStat;
  dateStamp: string; // "31.12.26"
};

/** Shape returned by /api/spotify/wrapped (raw-ish; normalized in the browser so local time zone is used). */
export type SpotifyWrappedPayload = {
  displayName?: string;
  topArtists: { name: string; imageUrl?: string }[];
  topTracks: { name: string; artist: string; imageUrl?: string; durationMs: number }[];
  recent: { playedAt: string; durationMs: number; artist: string }[];
};

export type ApiErrorCode = "not_logged_in" | "expired" | "not_allowlisted" | "empty" | "rate_limited" | "config" | "unknown";

export type ApiError = { error: ApiErrorCode; message: string };
