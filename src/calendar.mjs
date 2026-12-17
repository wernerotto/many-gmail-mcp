import { createHash, randomUUID } from "node:crypto";
import { HubError, calendarMode, connectHint, settingsPlace } from "./config.mjs";
import { at, dateOf, wall, weekday } from "./zone.mjs";
import { google } from "./google.mjs";

const API = "https://www.googleapis.com/calendar/v3";
const DAY = 86_400_000;
/** Private marker on the "Busy" copies this tool makes, so it only ever touches its own. */
export const COPY_MARKER = "manyGmailBusyCopy";
const FIELDS = "nextPageToken,items(id,iCalUID,summary,location,htmlLink,status,transparency,eventType,start,end,attendees(self,responseStatus),extendedProperties/private)";

/* ---------- time ---------- */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;

/** "2026-12-17" is that day in local time; anything else is read as a date and time. */
export function parseWhen(text, { endOfDay = false } = {}) {
  const day = DATE_ONLY.exec(String(text).trim());
  const time = DATE_TIME.exec(String(text).trim()); // no zone given: the person's own clock
  const ms = day ? at(Number(day[1]), Number(day[2]), Number(day[3]) + (endOfDay ? 1 : 0))
    : time ? at(Number(time[1]), Number(time[2]), Number(time[3]), Number(time[4]), Number(time[5]))
    : new Date(text).getTime();
  if (Number.isNaN(ms)) {
    throw new HubError(`"${text}" is not a date. Use 2026-12-17 or 2026-12-17T14:30.`);
  }
  return ms;
}

/** Start and end in milliseconds. Defaults: from now, for `days` days. */
export function range(start, end, { days = 7, now = Date.now() } = {}) {
  const from = start ? parseWhen(start) : now;
  const to = end ? parseWhen(end, { endOfDay: true }) : from + days * DAY;
  if (to <= from) throw new HubError("The end must be after the start.");
  if (to - from > 370 * DAY) throw new HubError("Ask for at most a year at a time.");
  return { from, to };
}

const point = (p) => (p.dateTime ? new Date(p.dateTime).getTime() : parseWhen(p.date));

/* ---------- events ---------- */

/**
 * One Google event as this tool sees it, or null when it is not a real meeting of yours:
 * cancelled, declined, a birthday or working location, or a "Busy" copy of a meeting that
 * is already counted on another account (ours, or one carrying a marker listed in
 * settings.ignore_markers).
 */
export function normalise(raw, alias, ignore = []) {
  if (raw.status === "cancelled" || !raw.start || !raw.end) return null;
  if (raw.eventType === "workingLocation" || raw.eventType === "birthday") return null;
  const marks = raw.extendedProperties?.private || {};
  if ([COPY_MARKER, ...ignore].some((m) => marks[m])) return null;
  if ((raw.attendees || []).some((a) => a.self && a.responseStatus === "declined")) return null;
  const start = point(raw.start);
  const end = point(raw.end);
  return {
    key: `${raw.iCalUID || raw.id}|${start}|${end}`,
    title: raw.summary || "(no title)",
    start,
    end,
    allDay: !raw.start.dateTime,
    busy: raw.transparency !== "transparent",
    tentative: (raw.attendees || []).some((a) => a.self && ["tentative", "needsAction"].includes(a.responseStatus)),
    location: raw.location || "",
    link: raw.htmlLink || "",
    accounts: [alias],
  };
}

/** One entry per meeting, even when several of your accounts were invited to it. */
export function merge(events) {
  const byKey = new Map();
  for (const event of events) {
    const known = byKey.get(event.key);
    if (!known) {
      byKey.set(event.key, { ...event, accounts: [...event.accounts] });
      continue;
    }
    for (const alias of event.accounts) if (!known.accounts.includes(alias)) known.accounts.push(alias);
    known.busy = known.busy || event.busy;
    known.tentative = known.tentative && event.tentative;
  }
  return [...byKey.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Pairs of busy events that overlap. Expects events sorted by start. */
export function clashes(events) {
  const busy = events.filter((e) => e.busy);
  const pairs = [];
  for (let i = 0; i < busy.length; i++) {
    for (let j = i + 1; j < busy.length && busy[j].start < busy[i].end; j++) pairs.push([busy[i], busy[j]]);
  }
  return pairs;
}

/**
 * The merged calendar as plain data, for a page or program to draw. Times are milliseconds
 * since 1970; all-day events also carry their first and last day as dates, which do not
 * shift with the reader's time zone. `unread` must be shown: those calendars are missing.
 */
export function calendarData({ events, unread, read }, { from, to, zone, settings = {} }) {
  const pairs = clashes(events);
  const clashing = new Set(pairs.flat().map((e) => e.key));
  const id = new Map(events.map((e, i) => [e.key, i]));
  return {
    from,
    to,
    zone,
    generated: Date.now(),
    working_hours: settings.working_hours || null,
    accounts: read,
    unread,
    events: events.map((e, i) => ({
      id: i,
      title: e.title,
      start: e.start,
      end: e.end,
      all_day: e.allDay,
      ...(e.allDay ? { first_day: localDate(e.start), last_day: localDate(e.end - 1) } : {}),
      busy: e.busy,
      tentative: e.tentative,
      clash: clashing.has(e.key),
      accounts: e.accounts,
      location: e.location,
      link: e.link,
    })),
    clashes: pairs.map(([a, b]) => [id.get(a.key), id.get(b.key)]),
  };
}

/** Busy events that overlap the given time. */
export function overlapping(events, from, to) {
  return events.filter((e) => e.busy && e.start < to && e.end > from);
}

function clock(text, fallback) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text ?? fallback);
  if (!m || Number(m[1]) > 24 || Number(m[2]) > 59) throw new HubError(`"${text}" is not a time. Use 09:00.`);
  return { h: Number(m[1]), m: Number(m[2]) };
}

/** Gaps of at least `minutes` inside working hours, in local time. */
export function freeSlots(events, { from, to, minutes = 30, dayStart, dayEnd, weekends = false }) {
  const opens = clock(dayStart, "09:00");
  const closes = clock(dayEnd, "18:00");
  const busy = events.filter((e) => e.busy);
  const slots = [];
  const first = wall(from);
  for (let i = 0; at(first.y, first.m, first.d + i) < to; i++) {
    const dow = weekday(first.y, first.m, first.d + i);
    if (!weekends && (dow === 0 || dow === 6)) continue;
    const open = Math.max(from, at(first.y, first.m, first.d + i, opens.h, opens.m));
    const close = Math.min(to, at(first.y, first.m, first.d + i, closes.h, closes.m));
    let cursor = open;
    for (const e of busy) {
      if (e.end <= cursor || e.start >= close) continue;
      if (e.start - cursor >= minutes * 60_000) slots.push({ start: cursor, end: e.start });
      cursor = Math.max(cursor, e.end);
    }
    if (close - cursor >= minutes * 60_000) slots.push({ start: cursor, end: close });
  }
  return slots;
}

/* ---------- reading from Google ---------- */

async function pages(account, url) {
  const items = [];
  let pageToken;
  do {
    const next = new URL(url);
    if (pageToken) next.searchParams.set("pageToken", pageToken);
    const page = await google(account, next);
    items.push(...(page.items || []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return items;
}

/** The account's own calendars, or the ids listed under "calendars" in config.json. */
async function calendarIds(account) {
  if (Array.isArray(account.calendars)) return account.calendars;
  const list = await pages(account, `${API}/users/me/calendarList?minAccessRole=owner&fields=nextPageToken,items(id,hidden,deleted)`);
  return list.filter((c) => !c.hidden && !c.deleted).map((c) => c.id);
}

async function accountEvents(account, from, to, ignore) {
  const events = [];
  for (const id of await calendarIds(account)) {
    const url = new URL(`${API}/calendars/${encodeURIComponent(id)}/events`);
    url.search = new URLSearchParams({
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(to).toISOString(),
      singleEvents: "true",
      maxResults: "2500",
      fields: FIELDS,
    });
    for (const raw of await pages(account, url)) {
      const event = normalise(raw, account.alias, ignore);
      if (event) events.push(event);
    }
  }
  return events;
}

/**
 * Every account's events for the period, merged. `unread` lists accounts that could not be
 * read; callers must say so, because a calendar that was not read cannot be called free.
 */
export async function readAll(accounts, from, to, ignore = []) {
  accounts = accounts.filter((a) => calendarMode(a) !== "off");
  if (!accounts.length) throw new HubError(`No account with a calendar to read. ${connectHint()}`);
  const results = await Promise.allSettled(accounts.map((a) => accountEvents(a, from, to, ignore)));
  const events = [];
  const unread = [];
  results.forEach((result, i) => {
    if (result.status === "fulfilled") events.push(...result.value);
    else unread.push({ alias: accounts[i].alias, reason: result.reason?.message || String(result.reason) });
  });
  return { events: merge(events), unread, read: accounts.map((a) => a.alias) };
}

/* ---------- changing calendars (only for accounts set to "calendar": "book") ---------- */

function mustBook(account) {
  if (calendarMode(account) !== "book") {
    throw new HubError(`"${account.alias}" is read-only. To allow changes, set its calendar to "book" ${settingsPlace()}. ${connectHint(account.alias)}`);
  }
}

/** Creates the event on the account's main calendar. The caller has already checked for clashes. */
export async function createEvent(account, { title, from, to, attendees = [], description, location, meet = false }) {
  mustBook(account);
  for (const address of attendees) {
    if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(address)) throw new HubError(`"${address}" is not an email address.`);
  }
  const url = `${API}/calendars/primary/events?sendUpdates=${attendees.length ? "all" : "none"}${meet ? "&conferenceDataVersion=1" : ""}`;
  const event = await google(account, url, {
    method: "POST",
    body: {
      summary: title,
      description,
      location,
      start: { dateTime: new Date(from).toISOString() },
      end: { dateTime: new Date(to).toISOString() },
      attendees: attendees.map((email) => ({ email })),
      ...(meet ? { conferenceData: { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } } } : {}),
    },
  });
  return { link: event.htmlLink || "", meetLink: event.hangoutLink || "" };
}

export const copyKey = (event) => createHash("sha256").update(event.key).digest("hex");

/** Which copies to add and which to delete on one account, given every real meeting. */
export function planCopies(alias, events, existing) {
  const wanted = new Map(events.filter((e) => e.busy && !e.accounts.includes(alias)).map((e) => [copyKey(e), e]));
  const remove = [];
  let kept = 0;
  for (const copy of existing) {
    const key = copy.extendedProperties?.private?.key;
    if (wanted.has(key)) {
      wanted.delete(key); // already there; the key covers the times, so a moved meeting is replaced
      kept++;
    } else {
      remove.push(copy);
    }
  }
  return { add: [...wanted.entries()].map(([key, event]) => ({ key, event })), remove, kept };
}

const localDate = (ms) => dateOf(ms);

function existingCopies(account, from, to) {
  const url = new URL(`${API}/calendars/primary/events`);
  url.search = new URLSearchParams({
    privateExtendedProperty: `${COPY_MARKER}=1`,
    singleEvents: "true",
    maxResults: "2500",
    fields: "nextPageToken,items(id,extendedProperties/private)",
    ...(from ? { timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString() } : {}),
  });
  return pages(account, url);
}

const removeCopy = (account, copy) => google(account, `${API}/calendars/primary/events/${encodeURIComponent(copy.id)}`, { method: "DELETE" });

/**
 * Puts a private "Busy" entry on each bookable account for every meeting that sits on another
 * account, so people booking you through one calendar see the others' meetings as taken.
 * Only entries carrying this tool's marker are ever changed or deleted. Returns report lines.
 */
export async function syncBusyCopies(config, { dryRun = false, remove = false } = {}) {
  const targets = config.accounts.filter((a) => calendarMode(a) === "book");
  if (!targets.length) throw new HubError("No account allows changes. Set \"calendar\": \"book\" on the accounts that should receive busy copies, then connect them again.");
  const would = dryRun ? "would be " : "";

  if (remove) {
    const lines = [];
    for (const account of targets) {
      const copies = await existingCopies(account);
      if (!dryRun) for (const copy of copies) await removeCopy(account, copy);
      lines.push(`${account.alias}: ${copies.length} busy copies ${would}removed`);
    }
    return lines;
  }

  // Read everything before changing anything: a calendar that cannot be read must never
  // cause the copies of its meetings to be deleted elsewhere.
  const from = Date.now();
  const to = from + config.settings.busy_copy_days * DAY;
  const { events, unread } = await readAll(config.accounts, from, to, config.settings.ignore_markers);
  if (unread.length) {
    throw new HubError(`Nothing was changed: could not read ${unread.map((u) => `${u.alias} (${u.reason})`).join("; ")}`);
  }
  const existing = await Promise.all(targets.map((a) => existingCopies(a, from, to)));

  const lines = [];
  for (const [i, account] of targets.entries()) {
    const plan = planCopies(account.alias, events, existing[i]);
    if (!dryRun) {
      for (const copy of plan.remove) await removeCopy(account, copy);
      for (const { key, event } of plan.add) {
        await google(account, `${API}/calendars/primary/events?sendUpdates=none`, {
          method: "POST",
          body: {
            summary: "Busy",
            start: event.allDay ? { date: localDate(event.start) } : { dateTime: new Date(event.start).toISOString() },
            end: event.allDay ? { date: localDate(event.end) } : { dateTime: new Date(event.end).toISOString() },
            visibility: "private",
            transparency: "opaque",
            reminders: { useDefault: false, overrides: [] },
            extendedProperties: { private: { [COPY_MARKER]: "1", key } },
          },
        });
      }
    }
    lines.push(`${account.alias}: ${plan.add.length} ${would}added, ${plan.remove.length} ${would}removed, ${plan.kept} already in place`);
  }
  return lines;
}
