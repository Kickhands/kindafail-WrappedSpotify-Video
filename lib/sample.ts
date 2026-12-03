import { REEL_YEAR, dateStamp, makeFunStat } from "./stats";
import type { WrappedData } from "./types";

/** Entirely fictional artists and songs — no real band names or artwork. Images are generated procedurally. */
export function sampleData(): WrappedData {
  const topHour = 1;
  const topMonth = 7;
  return {
    source: "sample",
    year: REEL_YEAR,
    isEstimate: false,
    displayName: "Sample Listener",
    totalMinutes: 48213,
    minutesLabel: "MINUTES LISTENED",
    topArtists: [
      { name: "Glasshouse Saints", plays: 812 },
      { name: "Mira Solenne", plays: 604 },
      { name: "Night Ferry Choir", plays: 455 },
      { name: "Lumen Drift", plays: 391 },
      { name: "Halogen Youth", plays: 287 },
    ],
    topTracks: [
      { name: "Shower Glass", artist: "Glasshouse Saints", plays: 214 },
      { name: "Blue Hour Telegram", artist: "Mira Solenne", plays: 176 },
      { name: "Heat Map", artist: "Night Ferry Choir", plays: 149 },
      { name: "Ultramarine Static", artist: "Lumen Drift", plays: 131 },
      { name: "Last Train to Halogen", artist: "Halogen Youth", plays: 118 },
    ],
    uniqueArtists: 734,
    topMonth,
    topHour,
    funStat: makeFunStat(topHour, topMonth),
    dateStamp: dateStamp(REEL_YEAR),
  };
}
