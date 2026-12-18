// The week page of the shared service: every connected calendar as one, drawn without scripts.
import { COLOURS, esc, icon, page } from "./service-pages.mjs";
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
.weekhead{display:flex;flex-wrap:wrap;gap:1rem 2rem;align-items:flex-end;justify-content:space-between}
.seg{display:inline-flex;border:1px solid var(--strong);border-radius:10px;overflow:hidden;background:#fff}.seg a{display:inline-flex;align-items:center;gap:.35rem;padding:.55rem .95rem;font-size:.9rem;font-weight:600;color:var(--ink);text-decoration:none;border-left:1px solid var(--line)}.seg a:first-child{border-left:0}.seg a:hover{background:var(--bg)}.seg a.on{background:var(--tint);color:var(--accent)}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:.9rem}.stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:.9rem 1.1rem}
.stat b{display:block;font-family:var(--serif);font-weight:500;font-size:1.9rem;line-height:1.1;letter-spacing:-.02em;font-variant-numeric:lining-nums}.stat span{font-size:.82rem;color:var(--dim)}
.stat.bad{background:var(--bad-tint);border-color:#f0c9bf}.stat.bad b,.stat.bad span{color:var(--bad)}.stat.ok b{color:var(--accent-2)}
.legend{display:flex;flex-wrap:wrap;gap:.4rem .5rem;align-items:center}.legend .chip{background:#fff;font-size:.82rem;padding:.2rem .7rem}.dot{display:inline-block;width:.6rem;height:.6rem;border-radius:3px;background:var(--c)}
.key{margin-left:auto;display:flex;flex-wrap:wrap;gap:.3rem 1rem;font-size:.8rem;color:var(--dim)}.key i{display:inline-block;width:1rem;height:.65rem;border-radius:3px;margin-right:.35rem;vertical-align:-1px}
.week{display:grid;grid-template-columns:3.4rem repeat(7,minmax(0,1fr));background:var(--card);border:1px solid var(--line);border-radius:var(--r);overflow:hidden;box-shadow:var(--shadow)}
.week h2{margin:0;height:3.1rem;padding:0 .6rem;font-family:var(--sans);letter-spacing:0;font-size:.74rem;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--dim);border-bottom:1px solid var(--line);display:flex;align-items:center;gap:.4rem;white-space:nowrap;overflow:hidden}
.week h2 em{font-style:normal;font-family:var(--serif);font-size:1.25rem;font-weight:500;letter-spacing:-.02em;color:var(--ink);text-transform:none}
.day{border-left:1px solid var(--line);min-width:0}.day.now{background:#fafcfb}.day.now h2{color:var(--accent-2)}.day.now h2 em{display:inline-flex;align-items:center;justify-content:center;min-width:1.9rem;height:1.9rem;padding:0 .3rem;border-radius:99px;background:var(--accent);color:#fff;font-size:1.05rem}
.day.rest{background:#fbfcfb}
.allday{height:calc(.5rem + var(--ad)*1.75rem);padding:.25rem;border-bottom:1px solid var(--line);overflow:hidden}
.lane{position:relative;height:calc(var(--hours)*3.4rem);background:repeating-linear-gradient(to bottom,transparent 0,transparent calc(3.4rem - 1px),var(--line) calc(3.4rem - 1px),var(--line) 3.4rem)}
.off{position:absolute;left:0;right:0;top:var(--t);height:var(--h);background:repeating-linear-gradient(135deg,rgba(15,26,23,.025) 0 6px,transparent 6px 12px),rgba(244,246,244,.7)}
.nowline{position:absolute;left:0;right:0;top:var(--t);height:2px;background:var(--bad);z-index:2}.nowline::before{content:"";position:absolute;left:-4px;top:-3px;width:8px;height:8px;border-radius:50%;background:var(--bad)}
.ev{display:block;font-size:.76rem;line-height:1.3;padding:.2rem .4rem;border-radius:6px;overflow:hidden;color:var(--ink);background:color-mix(in srgb,var(--c) 15%,#fff);border-left:3px solid var(--c);text-decoration:none;transition:box-shadow .15s}
a.ev:hover{color:var(--ink);box-shadow:0 2px 8px rgba(15,26,23,.16);z-index:3}
.lane .ev{position:absolute;top:calc(var(--t) + 1px);height:calc(var(--h) - 2px);left:calc(var(--l) + 3px);width:calc(var(--w) - 6px);min-height:1.25rem}
.ev b{display:block;font-weight:600;overflow:hidden;text-overflow:ellipsis}.ev span{display:block;color:var(--soft);font-size:.7rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ev.free{background:#fff;border:1px dashed var(--c);border-left:3px dashed var(--c)}.ev.clash{outline:2px solid var(--bad);outline-offset:-1px;z-index:1;background:color-mix(in srgb,var(--bad) 9%,#fff)}
.allday .ev{margin-bottom:.2rem;height:1.55rem;white-space:nowrap}.lane .ev.short span{display:none}.allday .ev span{display:none}
.times{font-size:.7rem;color:var(--dim);font-variant-numeric:tabular-nums}.times .lane{background:none}.times i{position:absolute;right:.45rem;top:var(--t);font-style:normal;transform:translateY(-.5rem);background:var(--card);padding:0 .15rem}.times i:first-child{transform:translateY(.15rem)}
.empty-day{display:none}
.clashes .pair{display:flex;gap:.9rem;align-items:flex-start;border-top:1px solid #f0c9bf;padding:.8rem 0}.clashes .pair:first-of-type{border-top:0}.clashes .pair:last-child{padding-bottom:0}.clashes .when{flex:none;width:9.5rem;font-weight:600;font-size:.9rem}.clashes .when small{display:block;font-weight:400;color:var(--bad)}
.clashes .what{flex:1;min-width:0;font-size:.93rem}.clashes .what div{display:flex;gap:.5rem;align-items:baseline}.clashes .what small{color:var(--soft)}
.calm{text-align:center;padding:2.4rem 1rem}
@media (max-width:860px){.stats{grid-template-columns:repeat(2,1fr)}.key{margin-left:0}}
@media (max-width:760px){.week{display:block}.times,.off,.nowline{display:none}.day{border-left:0;border-top:1px solid var(--line);padding-bottom:.6rem}.day:first-of-type{border-top:0}.week h2{border-bottom:0;padding:.8rem .9rem .3rem;overflow:visible}
.allday{border-bottom:0;height:auto;padding:0 .7rem}.week h2{height:auto}.lane .ev.short span{display:block}.allday .ev{height:auto;white-space:normal}.lane{height:auto;background:none;padding:0 .7rem}.lane .ev{position:static;width:auto;height:auto;margin-top:.35rem;font-size:.9rem;padding:.45rem .6rem}.allday .ev{font-size:.9rem;padding:.45rem .6rem;margin:.35rem 0 0}
.ev span{font-size:.8rem;white-space:normal}.allday .ev span{display:block}.empty-day{display:block;color:var(--dim);font-size:.88rem;padding:.2rem .9rem 0;margin:0}
.clashes .pair{flex-direction:column;gap:.3rem}.clashes .when{width:auto}.seg a{padding:.5rem .7rem}}`;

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
export function calendarPage(data, week, { email, shared = null, now = Date.now() } = {}) {
  // `shared` ({ path, name }) draws the copy for someone holding the person's week link: no links into their accounts.
  const path = shared ? shared.path : "/calendar";
  const zone = data.zone;
  const colour = (alias) => COLOURS[Math.max(0, data.accounts.indexOf(alias)) % COLOURS.length];
  const clock = (ms) => {
    const w = wall(ms, zone);
    return `${pad(w.h)}:${pad(w.mi)}`;
  };
  const fmt = (options) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, ...options });
  const [dow, dom, month, long, short] = [fmt({ weekday: "short" }), fmt({ day: "numeric" }), fmt({ month: "long", year: "numeric" }), fmt({ day: "numeric", month: "long", year: "numeric" }), fmt({ weekday: "short", day: "numeric", month: "short" })];
  const noon = (ms) => ms + 12 * HOUR;
  const hoursOf = (text, fallback) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(text || "");
    return m ? Number(m[1]) + Number(m[2]) / 60 : fallback;
  };
  const work = { start: hoursOf(data.working_hours?.start, 9), end: hoursOf(data.working_hours?.end, 18) };

  // Each day's timed events, cut to the day; and the hours the grid must cover.
  // The grid always shows at least 08:00 to 21:00, wider for longer working hours or early and late events.
  let first = Math.min(8, Math.floor(work.start));
  let last = Math.max(21, Math.ceil(work.end));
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

  const many = data.accounts.length > 1;
  const box = (e, when, style) => {
    const cls = `ev${e.busy ? "" : " free"}${e.clash ? " clash" : ""}${when && e.end - e.start < 45 * 60000 ? " short" : ""}`;
    const from = [many || e.accounts.length > 1 ? e.accounts.join(", ") : "", ...(e.calendars || [])].filter(Boolean).join(", ");
    const meta = [when, from, e.clash ? "clash" : ""].filter(Boolean).join(" · ");
    const label = `<b>${esc(e.title || "(no title)")}</b>${meta ? `<span>${esc(meta)}</span>` : ""}`;
    const tip = esc(`${e.title || "(no title)"}${when ? `, ${when}` : ", all day"}, ${[...e.accounts, ...(e.calendars || [])].join(", ")}${e.clash ? ", clashes with another meeting" : ""}${e.busy ? "" : ", marked free"}`);
    const css = `--c:${colour(e.accounts[0])};${style}`;
    return e.link && !shared ? `<a class="${cls}" style="${css}" title="${tip}" href="${esc(e.link)}" rel="noopener noreferrer">${label}</a>` : `<div class="${cls}" style="${css}" title="${tip}">${label}</div>`;
  };

  const nowHour = now >= week.from && now < week.to ? (now - week.days[days.findIndex((d) => now >= week.days[d.i] && now < week.days[d.i + 1])]) / HOUR : -1;
  const columns = days.map((day) => {
    const today = week.iso(day.i) === week.today;
    const offs = [first < work.start ? `<div class="off" style="--t:0%;--h:${span(Math.min(work.start, last) - first)}"></div>` : "", last > work.end ? `<div class="off" style="--t:${pct(Math.max(work.end, first))};--h:${span(last - Math.max(work.end, first))}"></div>` : ""].join("");
    const line = today && nowHour >= first && nowHour <= last ? `<div class="nowline" style="--t:${pct(nowHour)}" title="Now, ${clock(now)}"></div>` : "";
    const timed = day.timed.map((t) => box(t.e, `${clock(t.from)}–${clock(t.to)}`, `--t:${pct(t.a)};--h:${span(t.b - t.a)};--l:${((t.lane / t.lanes) * 100).toFixed(2)}%;--w:${(100 / t.lanes).toFixed(2)}%`)).join("");
    const nothing = day.timed.length || day.whole.length ? "" : `<p class="empty-day">Nothing booked.</p>`;
    return `<section class="day${today ? " now" : ""}${day.i > 4 ? " rest" : ""}"><h2><em>${esc(dom.format(noon(day.start)))}</em>${esc(dow.format(noon(day.start)))}${today ? " · today" : ""}</h2><div class="allday">${day.whole.map((e) => box(e, "", "")).join("")}</div><div class="lane">${offs}${line}${timed}</div>${nothing}</section>`;
  });
  const ticks = Array.from({ length: hours }, (_, k) => `<i style="--t:${pct(first + k)}">${pad(first + k)}:00</i>`).join("");

  // The week in numbers: meetings, the hours they hold (overlaps counted once), and the fullest day.
  const timedAll = data.events.filter((e) => !e.all_day);
  const booked = (list) => {
    let total = 0;
    let end = -Infinity;
    for (const [from, to] of list.map((e) => [Math.max(e.start, week.from), Math.min(e.end, week.to)]).filter(([from, to]) => to > from).sort((x, y) => x[0] - y[0])) {
      total += Math.max(0, to - Math.max(from, end));
      end = Math.max(end, to);
    }
    return total / HOUR;
  };
  const busyHours = booked(timedAll.filter((e) => e.busy));
  const fullest = days.map((d) => ({ d, h: booked(d.timed.filter((t) => t.e.busy).map((t) => ({ start: t.from, end: t.to }))) })).sort((x, y) => y.h - x.h)[0];
  const tidy = (h) => (h >= 10 ? String(Math.round(h)) : String(Math.round(h * 10) / 10));
  const count = data.clashes.length;
  const clashText = count ? `${count} double booking${count === 1 ? "" : "s"} this week` : "No double bookings this week";

  const pairs = data.clashes.map(([i, j]) => [data.events[i], data.events[j]]).filter(([x, y]) => x && y).sort((p, q) => Math.max(p[0].start, p[1].start) - Math.max(q[0].start, q[1].start));
  const clashList = pairs.length ? `<div class="card warn clashes"><div class="cardhead"><span class="badge bad">${icon("clash")}</span><h2>${esc(clashText)}</h2></div>
${pairs.map(([x, y]) => {
    const from = Math.max(x.start, y.start);
    const to = Math.min(x.end, y.end);
    const one = (e) => `<div><span class="dot" style="--c:${colour(e.accounts[0])}"></span><span><strong>${esc(e.title || "(no title)")}</strong> <small>${esc(`${clock(e.start)}–${clock(e.end)} · ${[...e.accounts, ...(e.calendars || [])].join(", ")}`)}</small></span></div>`;
    return `<div class="pair"><div class="when">${esc(short.format(from))}<small>${clock(from)}–${clock(to)} overlap</small></div><div class="what">${one(x)}${one(y)}</div></div>`;
  }).join("")}</div>` : "";

  const sameMonth = wall(week.from, zone).m === wall(week.to - HOUR, zone).m;
  const title = sameMonth ? `${dom.format(noon(week.from))} – ${dom.format(week.to - 12 * HOUR)} ${month.format(noon(week.from))}` : `${long.format(noon(week.from))} – ${long.format(week.to - 12 * HOUR)}`;
  const thisWeek = week.iso(0) <= week.today && week.today <= week.iso(6);
  const whose = shared ? (shared.name ? `${shared.name}'s week` : "A shared week") : "Your week";
  return page(whose, `
<style>${STYLE}</style>
<div class="weekhead"><div class="head"><span class="eyebrow">${esc(whose)} · all calendars as one</span><h1>${esc(title)}</h1><p class="dim small">Times in ${esc(zone)}${shared ? " · shared with you by link" : email ? ` · signed in as ${esc(email)}` : ""}</p></div>
<nav class="seg" aria-label="Weeks"><a href="${path}?week=${week.prev}">← Earlier</a><a href="${path}"${thisWeek ? ' class="on" aria-current="true"' : ""}>This week</a><a href="${path}?week=${week.next}">Later →</a></nav></div>
${data.unread.length ? `<div class="card warn"><p class="err" role="alert">${icon("alert", 18)} Not shown, because the calendar could not be read: ${esc(data.unread.map((u) => u.alias).join(", "))}. A time that looks free here may not be.${shared ? "" : ` Check it on <a href="/accounts">your accounts</a>: add the account again, or replace the calendar link.`}</p></div>` : ""}
<div class="stats">
<div class="stat"><b>${timedAll.length + data.events.filter((e) => e.all_day).length}</b><span>meeting${data.events.length === 1 ? "" : "s"} and events</span></div>
<div class="stat"><b>${tidy(busyHours)}<small style="font-size:1rem"> h</small></b><span>booked, overlaps counted once</span></div>
<div class="stat"><b style="font-size:1.5rem;line-height:1.38">${fullest && fullest.h > 0 ? esc(short.format(noon(fullest.d.start))) : "–"}</b><span>${fullest && fullest.h > 0 ? `fullest day, ${tidy(fullest.h)} h` : "no fullest day yet"}</span></div>
<div class="stat ${count ? "bad" : "ok"}" role="status"><b>${count}</b><span>${esc(clashText)}</span></div></div>
<div class="legend">${data.accounts.map((a) => `<span class="chip"><i class="dot" style="--c:${colour(a)}"></i>${esc(a)}</span>`).join("")}
<span class="key"><span><i style="border:1px dashed var(--dim)"></i>Marked free</span><span><i style="outline:2px solid var(--bad);outline-offset:-2px"></i>Double booking</span><span><i style="background:repeating-linear-gradient(135deg,rgba(15,26,23,.12) 0 3px,transparent 3px 6px)"></i>Outside working hours</span></span></div>
${data.events.length ? "" : `<div class="card calm"><span class="badge" style="margin:0 auto .8rem">${icon("calendar")}</span><h2>A clear week</h2><p class="dim">Nothing is booked in any connected calendar this week.</p></div>`}
<div class="week" style="--hours:${hours};--ad:${Math.max(1, ...days.map((d) => d.whole.length))}"><div class="times"><h2>&nbsp;</h2><div class="allday"></div><div class="lane">${ticks}</div></div>${columns.join("")}</div>
${clashList}
${shared ? `<p class="dim small">This page was shared with you by link. It only shows: nothing can be changed from here. Please keep the link to yourself.</p>` : `<p class="dim small">This page only looks: it changes nothing in your calendars. Meetings from Google open in Google Calendar. Change your time zone and working hours on <a href="/accounts">your accounts</a>.</p>`}`, { kind: "wide", active: shared ? "" : "week" });
}
