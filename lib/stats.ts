import type { FunStat } from "./types";

export const REEL_YEAR = 2026;
export const MONTHS = [
  "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
  "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER",
];

export function hourLabel(h: number): string {
  const suffix = h < 12 ? "AM" : "PM";
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr} ${suffix}`;
}

export function dateStamp(year = REEL_YEAR): string {
  return `31.12.${String(year).slice(-2)}`;
}

function persona(h: number): string {
  if (h <= 4) return "NIGHT OWL";
  if (h <= 8) return "EARLY BIRD";
  if (h <= 11) return "MORNING ROUTINE";
  if (h <= 16) return "DAYDREAMER";
  if (h <= 20) return "GOLDEN HOUR";
  return "NIGHT OWL";
}

export function makeFunStat(topHour: number | null, topMonth: number | null): FunStat {
  if (topHour != null) {
    return {
      title: persona(topHour),
      value: hourLabel(topHour),
      caption: topMonth != null ? `LOUDEST MONTH · ${MONTHS[topMonth]}` : "YOUR MOST ACTIVE HOUR",
    };
  }
  if (topMonth != null) {
    return { title: "PEAK SEASON", value: MONTHS[topMonth], caption: "YOUR LOUDEST MONTH" };
  }
  return { title: "ON REPEAT", value: "ALL YEAR", caption: "NO SKIPS, NO REGRETS" };
}

export function argmax(arr: number[]): number | null {
  let best = -1;
  let idx: number | null = null;
  arr.forEach((v, i) => {
    if (v > best && v > 0) {
      best = v;
      idx = i;
    }
  });
  return idx;
}
