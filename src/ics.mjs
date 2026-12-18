// A calendar kept outside Google, read through the link it is published at (an .ics feed):
// an iCloud calendar with "Public Calendar" switched on, for example. Read-only by nature.
import { createHash } from "node:crypto";
import { HubError, linkUrl } from "./config.mjs";
import { at, validZone, wall, weekday, zoneOf } from "./zone.mjs";

const DAY = 86_400_000;
const MAX_BYTES = 8_000_000;
const CACHE_MS = 60_000;
const cache = new Map(); // address -> { at, text }

async function fetchLink(address) {
  const known = cache.get(address);
  if (known && Date.now() - known.at < CACHE_MS) return known.text;
  let next = linkUrl(address);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(next, { redirect: "manual", headers: { accept: "text/calendar, text/plain" }, signal: AbortSignal.timeout(20_000) });
    const moved = res.status >= 300 && res.status < 400 && res.headers.get("location");
    if (moved) {
      next = linkUrl(new URL(moved, next).href); // every hop is checked like the first
      continue;
    }
    if (!res.ok) throw new HubError(`the link answered ${res.status}. Check that the calendar is still published`);
    if (Number(res.headers.get("content-length")) > MAX_BYTES) throw new HubError("the calendar is too large to read");
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new HubError("the calendar is too large to read");
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new HubError("the link did not return a calendar");
    if (cache.size > 500) cache.clear();
    cache.set(address, { at: Date.now(), text });
    return text;
  }
  throw new HubError("the link redirects too many times");
}

/* ---------- reading the file ---------- */

const unfold = (text) => text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
const plain = (value) => String(value ?? "").replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();

function property(line) {
  const m = /^([A-Za-z0-9-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:]*))*):(.*)$/.exec(line);
  if (!m) return null;
  const params = {};
  for (const p of m[2].matchAll(/;([^=;:]+)=(?:"([^"]*)"|([^;:]*))/g)) params[p[1].toUpperCase()] = p[2] ?? p[3];
  return { name: m[1].toUpperCase(), params, value: m[3].trim() };
}

/** Each VEVENT as { NAME: [property, ...] }. Alarms inside an event are skipped. */
function blocks(text) {
  const events = [];
  let event = null;
  let nested = 0;
  for (const line of unfold(text)) {
    const p = property(line);
    if (!p) continue;
    if (p.name === "BEGIN" && p.value.toUpperCase() === "VEVENT") event = {};
    else if (p.name === "BEGIN" && event) nested++;
    else if (p.name === "END" && event && nested) nested--;
    else if (p.name === "END" && p.value.toUpperCase() === "VEVENT") {
      if (event) events.push(event);
      event = null;
    } else if (event && !nested) (event[p.name] ||= []).push(p);
  }
  return events;
}

/** A date or date-time as written: its own clock reading and the zone that clock is in. */
function stamp({ value, params }) {
  const day = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (day) return { y: +day[1], m: +day[2], d: +day[3], h: 0, mi: 0, s: 0, allDay: true, zone: zoneOf() };
  const t = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/i.exec(value);
  if (!t) throw new HubError(`it has a date this tool cannot read (${value.slice(0, 30)})`);
  if (!t[7] && params.TZID && !validZone(params.TZID)) throw new HubError(`it uses a time zone this tool does not know (${params.TZID.slice(0, 40)})`);
  return { y: +t[1], m: +t[2], d: +t[3], h: +t[4], mi: +t[5], s: +(t[6] || 0), allDay: false, zone: t[7] ? "UTC" : params.TZID || zoneOf() };
}

const msOf = (s) => at(s.y, s.m, s.d, s.h, s.mi, s.zone) + s.s * 1000;
/** A calendar date as a number, for comparing and stepping dates without any zone. */
const civil = (y, m, d) => Date.UTC(y, m - 1, d);
const ymd = (c) => { const x = new Date(c); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; };
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function duration(text) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(text);
  if (!m) throw new HubError(`it has a length this tool cannot read (${text.slice(0, 30)})`);
  return (Number(m[2] || 0) * 7 * 86400 + Number(m[3] || 0) * 86400 + Number(m[4] || 0) * 3600 + Number(m[5] || 0) * 60 + Number(m[6] || 0)) * 1000;
}

/* ---------- repeating events ---------- */

const WEEKDAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function rule(text) {
  const r = Object.fromEntries(text.split(";").filter(Boolean).map((part) => {
    const [k, v = ""] = part.split("=");
    return [k.toUpperCase(), v.toUpperCase()];
  }));
  const cannot = () => new HubError(`it has a repeating event this tool cannot read (${text.slice(0, 80)})`);
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(r.FREQ)) throw cannot();
  if (["BYWEEKNO", "BYYEARDAY", "BYHOUR", "BYMINUTE", "BYSECOND"].some((k) => r[k])) throw cannot();
  const numbers = (k) => {
    if (!r[k]) return null;
    const list = r[k].split(",").map(Number);
    if (list.some((n) => !Number.isInteger(n) || n === 0)) throw cannot();
    return list;
  };
  const byday = r.BYDAY ? r.BYDAY.split(",").map((d) => {
    const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d);
    if (!m) throw cannot();
    return { nth: m[1] ? Number(m[1]) : 0, wd: WEEKDAYS[m[2]] };
  }) : null;
  if (r.FREQ === "YEARLY" && byday && !r.BYMONTH) throw cannot(); // "the 20th Monday of the year"
  if (byday?.some((d) => d.nth) && !["MONTHLY", "YEARLY"].includes(r.FREQ)) throw cannot();
  const interval = r.INTERVAL ? Number(r.INTERVAL) : 1;
  const count = r.COUNT ? Number(r.COUNT) : null;
  if (!Number.isInteger(interval) || interval < 1 || (count !== null && (!Number.isInteger(count) || count < 1))) throw cannot();
  return { freq: r.FREQ, interval, count, until: r.UNTIL || null, byday, bymonthday: numbers("BYMONTHDAY"), bymonth: numbers("BYMONTH"), bysetpos: numbers("BYSETPOS"), wkst: WEEKDAYS[r.WKST] ?? 1 };
}

/** The days of one month the rule picks, e.g. the 15th, every Tuesday, or the last Friday. */
function monthDays(y, m, r, startDay) {
  const n = daysIn(y, m);
  let days = null;
  if (r.bymonthday) days = r.bymonthday.map((d) => (d > 0 ? d : n + 1 + d)).filter((d) => d >= 1 && d <= n);
  if (r.byday) {
    const hits = [];
    for (const { nth, wd } of r.byday) {
      const all = [];
      for (let d = 1; d <= n; d++) if (weekday(y, m, d) === wd) all.push(d);
      if (!nth) hits.push(...all);
      else if (all.at(nth > 0 ? nth - 1 : nth) !== undefined) hits.push(all.at(nth > 0 ? nth - 1 : nth));
    }
    days = days ? days.filter((d) => hits.includes(d)) : hits;
  }
  if (!days) days = startDay <= n ? [startDay] : [];
  return [...new Set(days)].sort((a, b) => a - b);
}

/** The dates (as civil numbers, in order) the rule picks in its i-th day, week, month or year. */
function period(r, start, i) {
  const first = civil(start.y, start.m, start.d);
  let dates = [];
  if (r.freq === "DAILY") {
    const c = first + i * r.interval * DAY;
    const { m, d, y } = ymd(c);
    const n = daysIn(y, m);
    const ok = (!r.bymonthday || r.bymonthday.some((x) => (x > 0 ? x : n + 1 + x) === d)) && (!r.byday || r.byday.some((x) => x.wd === new Date(c).getUTCDay()));
    dates = ok ? [c] : [];
  } else if (r.freq === "WEEKLY") {
    const startDay = new Date(first).getUTCDay();
    const week = first - ((startDay - r.wkst + 7) % 7) * DAY + i * r.interval * 7 * DAY;
    dates = (r.byday ? r.byday.map((x) => x.wd) : [startDay]).map((wd) => week + ((wd - r.wkst + 7) % 7) * DAY);
  } else if (r.freq === "MONTHLY") {
    const { y, m } = ymd(Date.UTC(start.y, start.m - 1 + i * r.interval, 1));
    dates = monthDays(y, m, r, start.d).map((d) => civil(y, m, d));
  } else {
    const y = start.y + i * r.interval;
    for (const m of r.bymonth || [start.m]) {
      const days = r.byday || r.bymonthday ? monthDays(y, m, r, start.d) : start.d <= daysIn(y, m) ? [start.d] : [];
      dates.push(...days.map((d) => civil(y, m, d)));
    }
  }
  if (r.bymonth && r.freq !== "YEARLY") dates = dates.filter((c) => r.bymonth.includes(ymd(c).m));
  dates = [...new Set(dates)].sort((a, b) => a - b);
  if (r.bysetpos) dates = [...new Set(r.bysetpos.map((p) => dates.at(p > 0 ? p - 1 : p)).filter((c) => c !== undefined))].sort((a, b) => a - b);
  return dates;
}

/** Start times of a repeating event that could touch the window. `length` is how long each lasts. */
function repeats(start, text, length, from, to) {
  const r = rule(text);
  const first = civil(start.y, start.m, start.d);
  let untilMs = Infinity;
  let untilCivil = Infinity;
  if (r.until) {
    const u = stamp({ value: r.until, params: {} });
    untilCivil = civil(u.y, u.m, u.d);
    untilMs = u.allDay ? at(u.y, u.m, u.d + 1, 0, 0, start.zone) - 1 : msOf({ ...u, zone: /Z$/i.test(r.until) ? "UTC" : start.zone });
  }
  const step = { DAILY: DAY, WEEKLY: 7 * DAY, MONTHLY: 28 * DAY, YEARLY: 365 * DAY }[r.freq] * r.interval;
  // Without a count, the periods long before the window need not be walked through.
  let i = r.count === null ? Math.max(0, Math.floor((from - length - first) / (step * 1.2)) - 2) : 0;
  const out = [];
  let counted = 0;
  for (let walked = 0; walked < 60_000; walked++, i++) {
    const dates = period(r, start, i);
    const opens = dates[0] ?? first + i * step * 0.9; // roughly where this period begins
    if (opens - 2 * DAY > to || opens - 2 * DAY > untilCivil) break;
    for (const c of dates) {
      if (c < first) continue;
      if (c - DAY > untilCivil || (r.count !== null && counted >= r.count)) return out;
      counted++;
      if (c + 2 * DAY + length < from) continue; // well before the window: counted, not needed
      const { y, m, d } = ymd(c);
      const ms = msOf({ ...start, y, m, d });
      if (ms > untilMs) return out;
      if (ms >= to) continue;
      out.push(ms);
    }
  }
  return out;
}

/* ---------- events ---------- */

/**
 * Every event of the file that touches the window, in the shape the rest of this tool uses.
 * Repeating events are worked out here, with their skipped and moved occurrences.
 */
export function eventsFromIcs(text, alias, from, to) {
  const one = (block, name) => block[name]?.[0];
  const masters = [];
  const moved = new Map(); // uid -> the start times that single entries replace
  for (const block of blocks(text)) {
    if (!one(block, "DTSTART")) continue;
    const start = stamp(one(block, "DTSTART"));
    const startMs = msOf(start);
    let endMs;
    if (one(block, "DTEND")) endMs = msOf(stamp(one(block, "DTEND")));
    else if (one(block, "DURATION")) endMs = start.allDay ? at(start.y, start.m, start.d + Math.max(1, Math.round(duration(one(block, "DURATION").value) / DAY)), 0, 0, start.zone) : startMs + duration(one(block, "DURATION").value);
    else endMs = start.allDay ? at(start.y, start.m, start.d + 1, 0, 0, start.zone) : startMs;
    if (endMs < startMs) endMs = startMs;
    const title = plain(one(block, "SUMMARY")?.value) || "(no title)";
    const uid = one(block, "UID")?.value || createHash("sha256").update(`${title}|${startMs}`).digest("hex");
    const entry = {
      uid, start, startMs, endMs, title,
      location: plain(one(block, "LOCATION")?.value),
      cancelled: one(block, "STATUS")?.value.toUpperCase() === "CANCELLED",
      tentative: one(block, "STATUS")?.value.toUpperCase() === "TENTATIVE",
      busy: one(block, "TRANSP")?.value.toUpperCase() !== "TRANSPARENT",
      rule: one(block, "RRULE")?.value || "",
      skip: new Set((block.EXDATE || []).flatMap((p) => p.value.split(",").filter(Boolean).map((value) => msOf(stamp({ value, params: p.params }))))),
      extra: (block.RDATE || []).flatMap((p) => p.value.split(",").filter(Boolean).map((value) => msOf(stamp({ value: value.split("/")[0], params: p.params })))),
    };
    const replaces = one(block, "RECURRENCE-ID");
    if (replaces) {
      if (!moved.has(uid)) moved.set(uid, new Set());
      moved.get(uid).add(msOf(stamp(replaces)));
      entry.rule = "";
      entry.single = true;
    }
    masters.push(entry);
  }

  const events = [];
  for (const e of masters) {
    if (e.cancelled) continue;
    const length = e.endMs - e.startMs;
    // An all-day event keeps its number of days even when a clock change makes one shorter.
    const days = e.start.allDay ? Math.max(1, Math.round(length / DAY)) : 0;
    const gone = e.single ? new Set() : new Set([...e.skip, ...(moved.get(e.uid) || [])]);
    const starts = e.rule ? repeats(e.start, e.rule, length, from, to) : [e.startMs];
    for (const start of [...new Set([...starts, ...(e.single ? [] : e.extra)])]) {
      if (gone.has(start)) continue;
      let end = start + length;
      if (days) {
        const w = wall(start, e.start.zone);
        end = at(w.y, w.m, w.d + days, 0, 0, e.start.zone);
      }
      if (start >= to || (end > start ? end <= from : start < from)) continue;
      events.push({
        key: `${e.uid}|${start}|${end}`,
        title: e.title,
        start,
        end,
        allDay: e.start.allDay,
        busy: e.busy,
        tentative: e.tentative,
        location: e.location,
        link: "",
        accounts: [alias],
        places: [],
        calendars: [],
      });
    }
  }
  return events;
}

/** The events of a linked calendar in the window. Failures say which link and why. */
export async function linkEvents(link, from, to) {
  try {
    return eventsFromIcs(await fetchLink(link.link), link.alias, from, to);
  } catch (error) {
    const why = error instanceof HubError ? error.message : error.name === "TimeoutError" ? "it took too long to answer" : "it could not be reached";
    throw new HubError(`The calendar link "${link.alias}" could not be read: ${why}.`);
  }
}
