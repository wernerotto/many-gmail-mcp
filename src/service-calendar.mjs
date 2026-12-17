// The week page of the shared service: every connected calendar as one, drawn without scripts.
import { esc, page } from "./service-pages.mjs";
import { at, wall, weekday } from "./zone.mjs";

const HOUR = 3600000;
const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => {
  const day = new Date(Date.UTC(y, m - 1, d));
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;
};

/** The Monday-to-Monday week holding `date` ("2026-12-17") or, without one, today. */
export function weekOf(date, zone, now = Date.now()) {
  const given = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  const w = wall(now, zone);
  const [y, m, d] = given ? [Number(given[1]), Number(given[2]), Number(given[3])] : [w.y, w.m, w.d];
  const first = d - ((weekday(y, m, d) + 6) % 7);
  const days = Array.from({ length: 8 }, (_, i) => at(y, m, first + i, 0, 0, zone));
  return { days, from: days[0], to: days[7], date: iso(y, m, first), prev: iso(y, m, first - 7), next: iso(y, m, first + 7), today: iso(w.y, w.m, w.d), iso: (i) => iso(y, m, first + i) };
}

const STYLE = `
main.wide{max-width:72rem}
.nav{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}.nav a.btn{margin-top:0}
.legend{display:flex;flex-wrap:wrap;gap:.3rem 1rem;align-items:center}.dot{display:inline-block;width:.7rem;height:.7rem;border-radius:3px;margin-right:.35rem;background:var(--c)}
.flag{padding:.3rem .8rem;border-radius:99px;font-weight:600;font-size:.88rem}.flag.bad{background:#fbe9e4;color:var(--bad)}.flag.ok{background:var(--tint);color:var(--accent-2)}
.week{display:grid;grid-template-columns:3.2rem repeat(7,minmax(0,1fr));background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden;box-shadow:var(--shadow)}
.week h2{margin:0;padding:.6rem .5rem;font-family:var(--sans);letter-spacing:0;font-size:.85rem;font-weight:600;color:var(--dim);border-bottom:1px solid var(--line)}.week h2.now{color:var(--accent-2);box-shadow:inset 0 -2px 0 var(--accent-2)}
.day{border-left:1px solid var(--line);min-width:0}.allday{min-height:1.9rem;padding:.2rem;border-bottom:1px solid var(--line)}
.lane{position:relative;height:calc(var(--hours)*3rem);background:repeating-linear-gradient(to bottom,transparent 0,transparent calc(3rem - 1px),var(--line) calc(3rem - 1px),var(--line) 3rem)}
.off{position:absolute;left:0;right:0;top:var(--t);height:var(--h);background:var(--bg);opacity:.6}
.ev{display:block;font-size:.75rem;line-height:1.25;padding:.15rem .3rem;border-radius:5px;overflow:hidden;color:var(--ink);background:color-mix(in srgb,var(--c) 16%,#fff);border-left:3px solid var(--c);text-decoration:none}
.lane .ev{position:absolute;top:var(--t);height:var(--h);left:calc(var(--l) + 2px);width:calc(var(--w) - 4px);min-height:1.1rem}
.ev.free{background:transparent;border:1px dashed var(--c)}.ev.clash{outline:2px solid var(--bad);outline-offset:-1px;z-index:1}
.ev b{font-weight:600}.ev span{color:var(--dim)}.allday .ev{margin-bottom:.15rem}
.times{font-size:.72rem;color:var(--dim)}.times .allday{border-bottom:1px solid var(--line)}.times .lane{background:none}.times i{position:absolute;right:.3rem;top:var(--t);font-style:normal;transform:translateY(-.1rem)}
.empty{display:none}
@media (max-width:760px){.week{display:block}.times,.off{display:none}.day{border-left:0;border-top:1px solid var(--line)}.day:first-of-type{border-top:0}.week h2{border-bottom:0;padding-bottom:0}
.allday{border-bottom:0;min-height:0;padding:.2rem .4rem}.week h2.now{box-shadow:none}.nav a.btn{padding:.5rem .8rem}.lane{height:auto;background:none;padding:0 .4rem .5rem}.lane .ev{position:static;width:auto;height:auto;margin-top:.25rem;font-size:.9rem}.allday .ev{font-size:.9rem}.empty{display:block;color:var(--dim);font-size:.9rem;padding:0 .4rem .5rem}}`;

const COLOURS = ["#1d5a49", "#b07a2a", "#3f6fa8", "#8a4f8f", "#5d6b2f"]; // green and brass first, as on lutenant.com

/** Side-by-side columns for events that overlap within one day. */
function lanes(events) {
  const sorted = [...events].sort((a, b) => a.from - b.from || b.to - a.to);
  let group = [];
  let groupEnd = -Infinity;
  const close = () => {
    const count = Math.max(...group.map((e) => e.lane)) + 1;
    for (const e of group) e.lanes = count;
    group = [];
  };
  for (const e of sorted) {
    if (group.length && e.from >= groupEnd) close();
    const taken = new Set(group.filter((o) => o.to > e.from).map((o) => o.lane));
    e.lane = 0;
    while (taken.has(e.lane)) e.lane += 1;
    group.push(e);
    groupEnd = Math.max(groupEnd, e.to);
  }
  if (group.length) close();
  return sorted;
}

/** The week page. `data` is calendarData()'s result; `week` is weekOf()'s. */
export function calendarPage(data, week, { email } = {}) {
  const zone = data.zone;
  const colour = (alias) => COLOURS[Math.max(0, data.accounts.indexOf(alias)) % COLOURS.length];
  const clock = (ms) => {
    const w = wall(ms, zone);
    return `${pad(w.h)}:${pad(w.mi)}`;
  };
  const dayName = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short" });
  const long = new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "long", year: "numeric" });
  const hoursOf = (text, fallback) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(text || "");
    return m ? Number(m[1]) + Number(m[2]) / 60 : fallback;
  };
  const work = { start: hoursOf(data.working_hours?.start, 9), end: hoursOf(data.working_hours?.end, 18) };

  // Each day's timed events, cut to the day; and the hours the grid must cover.
  let first = Math.floor(work.start);
  let last = Math.ceil(work.end);
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = week.days[i];
    const end = week.days[i + 1];
    const timed = [];
    const whole = [];
    for (const e of data.events) {
      if (e.all_day) {
        if (e.first_day <= week.iso(i) && e.last_day >= week.iso(i)) whole.push(e);
      } else if (e.start < end && e.end > start) {
        const from = Math.max(e.start, start);
        const to = Math.max(Math.min(e.end, end), from + 1);
        const a = (from - start) / HOUR;
        const b = (to - start) / HOUR;
        first = Math.min(first, Math.floor(a));
        last = Math.max(last, Math.ceil(b));
        timed.push({ e, from, to, a, b });
      }
    }
    return { i, start, timed: lanes(timed), whole };
  });
  first = Math.max(0, first);
  last = Math.min(24, Math.max(last, first + 1));
  const hours = last - first;
  const pct = (h) => `${(((h - first) / hours) * 100).toFixed(3)}%`;
  const span = (h) => `${((h / hours) * 100).toFixed(3)}%`;

  const who = (e) => (e.accounts.length > 1 || data.accounts.length > 1 ? ` <span>${esc(e.accounts.join(", "))}</span>` : "");
  const box = (e, when, style) => {
    const cls = `ev${e.busy ? "" : " free"}${e.clash ? " clash" : ""}`;
    const label = `${when ? `${when} ` : ""}<b>${esc(e.title || "(no title)")}</b>${who(e)}${e.clash ? " <span>· clash</span>" : ""}`;
    const tip = esc(`${e.title || "(no title)"}${when ? `, ${when}` : ", all day"}, ${e.accounts.join(", ")}${e.clash ? ", clashes with another meeting" : ""}${e.busy ? "" : ", marked free"}`);
    const css = `--c:${colour(e.accounts[0])};${style}`;
    return e.link ? `<a class="${cls}" style="${css}" title="${tip}" href="${esc(e.link)}" rel="noopener noreferrer">${label}</a>` : `<div class="${cls}" style="${css}" title="${tip}">${label}</div>`;
  };

  const columns = days.map((day) => {
    const offs = [first < work.start ? `<div class="off" style="--t:0%;--h:${span(Math.min(work.start, last) - first)}"></div>` : "", last > work.end ? `<div class="off" style="--t:${pct(Math.max(work.end, first))};--h:${span(last - Math.max(work.end, first))}"></div>` : ""].join("");
    const timed = day.timed.map((t) => box(t.e, `${clock(t.from)}–${clock(t.to)}`, `--t:${pct(t.a)};--h:${span(t.b - t.a)};--l:${((t.lane / t.lanes) * 100).toFixed(2)}%;--w:${(100 / t.lanes).toFixed(2)}%`)).join("");
    const nothing = day.timed.length || day.whole.length ? "" : `<p class="empty">Nothing booked.</p>`;
    return `<section class="day"><h2${week.iso(day.i) === week.today ? ` class="now"` : ""}>${esc(dayName.format(day.start + 12 * HOUR))}</h2><div class="allday">${day.whole.map((e) => box(e, "", "")).join("")}</div><div class="lane">${offs}${timed}</div>${nothing}</section>`;
  });
  const ticks = Array.from({ length: hours }, (_, k) => `<i style="--t:${pct(first + k)}">${pad(first + k)}:00</i>`).join("");

  const count = data.clashes.length;
  const range = `${long.format(week.from + 12 * HOUR)} to ${long.format(week.to - 12 * HOUR)}`;
  return page("Your week", `
<style>${STYLE}</style>
<span class="eyebrow">All calendars as one</span><h1>Your week</h1><p class="dim">${esc(range)} · times in ${esc(zone)}${email ? ` · signed in as ${esc(email)}` : ""}</p>
<div class="row"><div class="nav"><a class="btn plain" href="/calendar?week=${week.prev}">← Earlier</a><a class="btn plain" href="/calendar">This week</a><a class="btn plain" href="/calendar?week=${week.next}">Later →</a></div>
<span class="flag ${count ? "bad" : "ok"}" role="status">${count ? `${count} double booking${count === 1 ? "" : "s"} this week` : "No double bookings this week"}</span></div>
${data.unread.length ? `<div class="card"><p class="err" role="alert">Not shown, because the calendar could not be read: ${esc(data.unread.map((u) => u.alias).join(", "))}. A time that looks free here may not be. Add the account again on <a href="/accounts">your accounts</a>.</p></div>` : ""}
<div class="legend small">${data.accounts.map((a) => `<span><i class="dot" style="--c:${colour(a)}"></i>${esc(a)}</span>`).join("")}<span class="dim">Dashed: marked free. Red outline: clash.</span></div>
<div class="week" style="--hours:${hours}"><div class="times"><h2>&nbsp;</h2><div class="allday"></div><div class="lane">${ticks}</div></div>${columns.join("")}</div>
<p class="dim small">This page only looks: it changes nothing in your calendars. Each meeting opens in Google Calendar. <a href="/accounts">Your accounts</a></p>`, { wide: true });
}
