// Dates and times in one person's time zone, whatever zone the server runs in.
import { tenant } from "./tenant.mjs";

const SYSTEM = Intl.DateTimeFormat().resolvedOptions().timeZone;
const formats = new Map();

/** The time zone to think in: the person's own, else the computer's. */
export const zoneOf = () => tenant()?.zone || SYSTEM;

export function validZone(zone) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return typeof zone === "string" && zone.length > 0;
  } catch {
    return false;
  }
}

function partsFormat(zone) {
  if (!formats.has(zone)) {
    formats.set(zone, new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }));
  }
  return formats.get(zone);
}

/** The clock on the wall in the zone at a moment: { y, m, d, h, mi, s }, month 1-12. */
export function wall(ms, zone = zoneOf()) {
  const p = {};
  for (const part of partsFormat(zone).formatToParts(ms)) p[part.type] = Number(part.value);
  return { y: p.year, m: p.month, d: p.day, h: p.hour, mi: p.minute, s: p.second };
}

const offset = (ms, zone) => {
  const w = wall(ms, zone);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
};

/** The moment the zone's clock shows this date and time. Days and hours may overflow. */
export function at(y, m, d, h = 0, mi = 0, zone = zoneOf()) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const first = guess - offset(guess, zone);
  return guess - offset(first, zone); // second pass settles the hours around a clock change
}

/** 0 (Sunday) to 6 for a calendar date. */
export const weekday = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** "2026-12-17" for a moment, in the zone. */
export function dateOf(ms, zone = zoneOf()) {
  const w = wall(ms, zone);
  return `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
}
