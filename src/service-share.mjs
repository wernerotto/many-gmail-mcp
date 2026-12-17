// The public free-time page of the shared service: when one person is free across all their
// calendars, and nothing else. No meeting titles, accounts or addresses ever reach this page.
import { freeSlots } from "./calendar.mjs";
import { BRAND, esc, icon, page } from "./service-pages.mjs";
import { at, wall } from "./zone.mjs";

const HOUR = 3600000;
const pad = (n) => String(n).padStart(2, "0");
export const SHARE_DAYS = [7, 14, 28];
export const SHARE_MINUTES = [30, 45, 60, 90];

/** What the owner chose, made safe: a name to show, how far ahead, and the shortest gap worth listing. */
export function shareChoices(body = {}) {
  const days = Number(body.days);
  const minutes = Number(body.minutes);
  return {
    name: String(body.name || "").replace(/\s+/g, " ").trim().slice(0, 60),
    days: SHARE_DAYS.includes(days) ? days : 14,
    minutes: SHARE_MINUTES.includes(minutes) ? minutes : 30,
  };
}

/**
 * Free time day by day, in the owner's zone, from the next half hour on. Must run inside the
 * owner's tenant, because the working day is theirs. Returns [{ day, opens, closes, slots }].
 */
export function freeDays(events, { now = Date.now(), days, minutes, zone, settings = {} }) {
  const from = Math.ceil(now / (HOUR / 2)) * (HOUR / 2);
  const w = wall(from, zone);
  const to = at(w.y, w.m, w.d + days, 0, 0, zone);
  const hours = { start: "09:00", end: "18:00", ...settings.working_hours };
  const slots = freeSlots(events, { from, to, minutes, dayStart: hours.start, dayEnd: hours.end, weekends: Boolean(settings.weekends) });
  const clockOf = (text) => {
    const [h, m] = String(text).split(":").map(Number);
    return h + m / 60;
  };
  const out = [];
  for (let i = 0; i < days; i++) {
    const start = at(w.y, w.m, w.d + i, 0, 0, zone);
    const end = at(w.y, w.m, w.d + i + 1, 0, 0, zone);
    const mine = slots.filter((s) => s.start >= start && s.start < end);
    if (mine.length) out.push({ day: start, opens: clockOf(hours.start), closes: clockOf(hours.end), slots: mine });
  }
  return { from, to, days: out };
}

const STYLE = `
.free .day{display:grid;grid-template-columns:8.5rem 1fr;gap:.3rem 1.2rem;align-items:center;border-top:1px solid var(--line);padding:1rem 0}.free .day:first-of-type{border-top:0;padding-top:.3rem}.free .day:last-child{padding-bottom:0}
.free .when b{display:block;font-family:var(--serif);font-weight:500;font-size:1.2rem;letter-spacing:-.01em}.free .when span{font-size:.82rem;color:var(--dim)}
.bar{position:relative;height:.6rem;border-radius:99px;background:var(--bg);border:1px solid var(--line);overflow:hidden}.bar i{position:absolute;top:0;bottom:0;left:var(--l);width:var(--w);background:var(--accent-2)}
.times{display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.55rem}.times span{font-size:.86rem;font-weight:500;padding:.2rem .65rem;border-radius:99px;background:var(--tint);color:var(--accent);font-variant-numeric:tabular-nums}.times small{font-weight:400;color:var(--accent-2)}
.promo{display:flex;flex-wrap:wrap;gap:.8rem 1.5rem;align-items:center;justify-content:space-between}.promo p{margin:0}
@media (max-width:560px){.free .day{grid-template-columns:1fr}}`;

/** The page a visitor sees. `view` is freeDays()'s result, or null when a calendar could not be read. */
export function freePage(view, { name, zone, minutes, days, now = Date.now() }) {
  const fmt = (options) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, ...options });
  const [weekdayName, dateName] = [fmt({ weekday: "long" }), fmt({ day: "numeric", month: "long" })];
  const clock = (ms) => {
    const w = wall(ms, zone);
    return `${pad(w.h)}:${pad(w.mi)}`;
  };
  const length = (ms) => {
    const m = Math.round(ms / 60000);
    return m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
  };
  const who = name ? `${esc(name)}'s free time` : "Free time";
  const rows = (view?.days || []).map((d) => {
    const span = Math.max(0.5, d.closes - d.opens);
    const dayStart = d.day;
    const bars = d.slots.map((s) => {
      const a = (s.start - dayStart) / HOUR - d.opens;
      const b = (s.end - dayStart) / HOUR - d.opens;
      return `<i style="--l:${((Math.max(0, a) / span) * 100).toFixed(2)}%;--w:${(((Math.min(span, b) - Math.max(0, a)) / span) * 100).toFixed(2)}%"></i>`;
    }).join("");
    return `<div class="day"><div class="when"><b>${esc(weekdayName.format(d.day + 12 * HOUR))}</b><span>${esc(dateName.format(d.day + 12 * HOUR))}</span></div>
<div><div class="bar" aria-hidden="true">${bars}</div><div class="times">${d.slots.map((s) => `<span>${clock(s.start)}–${clock(s.end)} <small>${length(s.end - s.start)}</small></span>`).join("")}</div></div></div>`;
  }).join("");
  const body = !view
    ? `<div class="card warn"><p class="err" role="alert">${icon("alert", 18)} Free time cannot be shown right now, because one of the calendars could not be read. Please try again later.</p></div>`
    : rows
      ? `<div class="card free">${rows}</div>`
      : `<div class="card" style="text-align:center;padding:2.2rem 1.5rem"><span class="badge" style="margin:0 auto .8rem">${icon("calendar")}</span><h2>Nothing free in the next ${days} days</h2><p class="dim">There is no gap of ${minutes} minutes or more inside working hours.</p></div>`;
  return page(name ? `${name}'s free time` : "Free time", `
<style>${STYLE}</style>
<div class="head"><span class="eyebrow">Free time · next ${days} days</span><h1>${who}</h1>
<p class="dim">Times when every one of ${name ? "their" : "this person's"} calendars is free, inside working hours. Gaps of ${minutes} minutes or more. All times are in <strong>${esc(zone)}</strong>.</p></div>
${body}
<p class="dim small">${icon("lock", 15)} This page shows free time only: no meeting names, no details. Checked ${clock(now)}, refreshed every few minutes. To book a time, reply to the person who sent you this link.</p>
<div class="card tinted promo"><p><strong>Want a page like this?</strong> ${BRAND.short} joins all your Google calendars into one week and one free-time link. Free in early access.</p><a class="btn small" href="/">Get your own ${icon("arrow", 16)}</a></div>`, { active: "" });
}
