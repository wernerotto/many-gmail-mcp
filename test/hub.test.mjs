import assert from "node:assert/strict";
import { test } from "node:test";
import { COPY_MARKER, calendarData, clashes, copyKey, freeSlots, merge, normalise, overlapping, parseWhen, planCopies, range } from "../src/calendar.mjs";
import { calendarMode, checkConfig, resolveAccount, resolveSender } from "../src/config.mjs";
import { scopesFor } from "../src/google.mjs";
import { bodyOf, buildMessage, createDraft, encodeHeader, htmlToText, sendEmail } from "../src/mail.mjs";

const config = checkConfig({
  accounts: [
    { alias: "personal", email: "w@gmail.com", name: "W O", use_for: ["coaching"] },
    { alias: "work", email: "w@work.example", use_for: ["leads"] },
    { alias: "club", email: "" },
  ],
});
const at = (h, m = 0, d = 17) => new Date(2026, 11, d, h, m).getTime();
const iso = (ms) => new Date(ms).toISOString();
const ev = (id, s, e, extra = {}) => ({ id, iCalUID: id, summary: id, start: { dateTime: iso(s) }, end: { dateTime: iso(e) }, ...extra });

test("routes by alias, address and purpose, and never guesses", () => {
  assert.equal(resolveAccount(config, "Coaching").alias, "personal");
  assert.equal(resolveAccount(config, "w@work.example").alias, "work");
  assert.equal(resolveAccount(config, "work").alias, "work");
  assert.throws(() => resolveAccount(config, "newsletter"), /No account matches/);
  assert.throws(() => resolveAccount(config, ""), /No account matches/);
  assert.throws(() => resolveAccount(config, undefined), /No account matches/);
});

test("a purpose may not point at two accounts", () => {
  assert.throws(() => checkConfig({ accounts: [{ alias: "a", email: "a@x.io", use_for: ["leads"] }, { alias: "b", email: "b@x.io", use_for: ["Leads"] }] }), /two senders/);
});

test("the message is From the account's own address", () => {
  const text = buildMessage(config.accounts[0], { to: ["a@b.co"], cc: ["c@d.co"], subject: "Hello", body: "Olá" });
  assert.match(text, /^From: "W O" <w@gmail\.com>\r\nTo: a@b\.co\r\nCc: c@d\.co\r\nSubject: Hello\r\n/);
  assert.equal(Buffer.from(text.split("\r\n\r\n")[1], "base64").toString(), "Olá");
});

test("headers cannot be injected and bad addresses are refused", () => {
  const text = buildMessage(config.accounts[1], { to: ["a@b.co"], subject: "Hi\r\nBcc: evil@x.io", body: "x" });
  assert.ok(!/^Bcc:/m.test(text));
  assert.throws(() => buildMessage(config.accounts[1], { to: ["a@b.co\r\nBcc: e@x.io"], subject: "s", body: "b" }), /not an email address/);
  assert.throws(() => buildMessage(config.accounts[1], { to: [], subject: "s", body: "b" }), /at least one/);
});

test("non-ASCII subjects are encoded in short words", () => {
  const subject = "Reunião sobre a proposta — próxima semana, às dezassete horas em Lisboa";
  const encoded = encodeHeader(subject);
  assert.ok(encoded.split("\r\n ").every((w) => w.length <= 75));
  const decoded = encoded.split("\r\n ").map((w) => Buffer.from(w.slice(10, -2), "base64").toString()).join("");
  assert.equal(decoded, subject);
});

test("html makes a two-part message", () => {
  const text = buildMessage(config.accounts[1], { to: ["a@b.co"], subject: "s", body: "plain", html: "<p>rich</p>" });
  assert.match(text, /multipart\/alternative/);
  assert.match(text, /text\/plain[\s\S]+text\/html/);
});

test("skips cancelled, declined, birthdays and Busy copies", () => {
  assert.equal(normalise(ev("a", at(9), at(10), { status: "cancelled" }), "personal"), null);
  assert.equal(normalise(ev("a", at(9), at(10), { attendees: [{ self: true, responseStatus: "declined" }] }), "personal"), null);
  assert.equal(normalise(ev("a", at(9), at(10), { eventType: "birthday" }), "personal"), null);
  assert.equal(normalise(ev("a", at(9), at(10), { extendedProperties: { private: { [COPY_MARKER]: "1" } } }), "personal"), null);
  assert.equal(normalise(ev("a", at(9), at(10), { extendedProperties: { private: { other: "1" } } }), "personal", ["other"]), null);
  assert.ok(normalise(ev("a", at(9), at(10), { extendedProperties: { private: { other: "1" } } }), "personal"));
  assert.equal(normalise(ev("a", at(9), at(10), { transparency: "transparent" }), "personal").busy, false);
  assert.equal(normalise({ id: "d", start: { date: "2026-12-17" }, end: { date: "2026-12-18" } }, "personal").allDay, true);
});

test("a meeting on two accounts is one event and does not clash with itself", () => {
  const events = merge([normalise(ev("m", at(9), at(10)), "personal"), normalise(ev("m", at(9), at(10)), "work")]);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].accounts, ["personal", "work"]);
  assert.equal(clashes(events).length, 0);
});

test("finds overlaps across accounts, not back-to-back or free events", () => {
  const events = merge([
    normalise(ev("coach", at(9), at(10)), "personal"),
    normalise(ev("lead", at(9, 30), at(10, 30)), "work"),
    normalise(ev("next", at(10, 30), at(11)), "club"),
    normalise(ev("fyi", at(9), at(11), { transparency: "transparent" }), "club"),
  ]);
  const pairs = clashes(events);
  assert.equal(pairs.length, 1);
  assert.deepEqual(pairs[0].map((e) => e.title), ["coach", "lead"]);
  assert.deepEqual(overlapping(events, at(10), at(10, 15)).map((e) => e.title), ["lead"]);
  assert.equal(overlapping(events, at(11), at(12)).length, 0);
});

test("free time is what is left of the working day", () => {
  const events = merge([normalise(ev("a", at(9), at(10)), "personal"), normalise(ev("b", at(9, 30), at(12)), "work"), normalise(ev("c", at(12, 15), at(17, 45)), "club")]);
  const slots = freeSlots(events, { from: at(0), to: at(0, 0, 18), minutes: 30 });
  assert.deepEqual(slots, []); // 12:00-12:15 and 17:45-18:00 are too short
  assert.deepEqual(freeSlots(events, { from: at(0), to: at(0, 0, 18), minutes: 15 }), [
    { start: at(12), end: at(12, 15) }, { start: at(17, 45), end: at(18) },
  ]);
  // Sat 19 and Sun 20 Dec 2026 are skipped unless asked for
  assert.equal(freeSlots([], { from: at(0, 0, 19), to: at(0, 0, 21) }).length, 0);
  assert.equal(freeSlots([], { from: at(0, 0, 19), to: at(0, 0, 21), weekends: true }).length, 2);
});

test("dates: a bare day is local, the end day is included", () => {
  assert.equal(parseWhen("2026-12-17"), at(0));
  assert.deepEqual(range("2026-12-17", "2026-12-17"), { from: at(0), to: at(0, 0, 18) });
  assert.deepEqual(range("2026-12-17", undefined, { days: 2 }), { from: at(0), to: at(0, 0, 19) });
  assert.throws(() => parseWhen("next tuesday"), /not a date/);
  assert.throws(() => range("2026-12-18", "2026-12-16"), /after the start/);
});

test("at most five accounts, and settings are checked", () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ alias: `a${i}`, email: `a${i}@x.io` }));
  assert.throws(() => checkConfig({ accounts: six }), /the most is 5/);
  assert.equal(checkConfig({ accounts: six.slice(0, 5) }).accounts.length, 5);
  assert.equal(checkConfig({ accounts: [] }).settings.working_hours.end, "18:00");
  assert.equal(checkConfig({ accounts: [], settings: { working_hours: { start: "08:00" } } }).settings.working_hours.start, "08:00");
  assert.throws(() => checkConfig({ accounts: [], settings: { working_hours: { start: "8am" } } }), /working_hours.start/);
  assert.throws(() => checkConfig({ accounts: [{ alias: "a", mail: "yes" }] }), /"mail" must be/);
});

test("an account is asked only for the access its settings need", () => {
  const has = (account, word) => scopesFor(account).some((s) => s.includes(word));
  assert.ok(has({ alias: "a" }, "gmail.compose") && has({ alias: "a" }, "calendar.readonly"));
  assert.ok(!has({ alias: "a", mail: "off" }, "gmail"));
  assert.ok(has({ alias: "a", mail: "draft" }, "gmail.compose"));
  assert.ok(!has({ alias: "a", calendar: false }, "calendar"));
});

test("drafts-only and mail-off accounts cannot send", async () => {
  const mail = { to: ["a@b.co"], subject: "s", body: "b" };
  const sender = (mode) => ({ account: { alias: "a", email: "a@x.io", mail: mode }, email: "a@x.io" });
  await assert.rejects(sendEmail(sender("draft"), mail), /drafts only/);
  await assert.rejects(sendEmail(sender("off"), mail), /no mail/);
  await assert.rejects(createDraft(sender("off"), mail), /switched off/);
});

test("an extra send-as address routes to its account and keeps its own address", () => {
  const cfg = checkConfig({ accounts: [
    { alias: "work", email: "me@work.example", name: "Me", use_for: ["clients"], send_as: [{ email: "sales@work.example", name: "Sales", use_for: ["leads"] }] },
    { alias: "home", email: "me@home.example" },
  ] });
  const leads = resolveSender(cfg, "leads");
  assert.deepEqual([leads.account.alias, leads.email, leads.name], ["work", "sales@work.example", "Sales"]);
  assert.equal(resolveSender(cfg, "clients").email, "me@work.example");
  assert.equal(resolveSender(cfg, "work").email, "me@work.example");
  assert.equal(resolveAccount(cfg, "sales@work.example").alias, "work");
  assert.match(buildMessage(leads, { to: ["a@b.co"], subject: "s", body: "b" }), /^From: "Sales" <sales@work\.example>/);
  assert.throws(() => checkConfig({ accounts: [{ alias: "a", email: "a@x.io", send_as: [{ email: "b@x.io" }] }, { alias: "b", email: "b@x.io" }] }), /two senders/);
  assert.throws(() => checkConfig({ accounts: [{ alias: "a", email: "a@x.io", mail: "off", send_as: [{ email: "b@x.io" }] }] }), /needs mail/);
});

test("extra access is asked for only when switched on", () => {
  const has = (account, word) => scopesFor(account).some((s) => s.endsWith(word));
  assert.ok(!has({ alias: "a" }, "gmail.readonly") && !has({ alias: "a" }, "calendar.events") && !has({ alias: "a" }, "gmail.settings.basic"));
  assert.ok(has({ alias: "a", read_mail: true }, "gmail.readonly"));
  assert.ok(has({ alias: "a", calendar: "book" }, "calendar.events") && has({ alias: "a", calendar: "book" }, "calendar.readonly"));
  assert.ok(has({ alias: "a", send_as: [{ email: "b@x.io" }] }, "gmail.settings.basic"));
  assert.deepEqual([undefined, true, false, "read", "book", "off"].map((calendar) => calendarMode({ calendar })), ["read", "read", "off", "read", "book", "off"]);
  assert.throws(() => checkConfig({ accounts: [{ alias: "a", calendar: "write" }] }), /"calendar" must be/);
});

test("a reply is threaded and takes the original subject", () => {
  const reply = { messageId: "<abc@mail.example>", references: "<first@mail.example>", subject: "Quote" };
  const text = buildMessage({ email: "me@x.io" }, { to: ["a@b.co"], body: "Thanks" }, reply);
  assert.match(text, /\r\nSubject: Re: Quote\r\nIn-Reply-To: <abc@mail\.example>\r\nReferences: <first@mail\.example> <abc@mail\.example>\r\n/);
  assert.match(buildMessage({ email: "me@x.io" }, { to: ["a@b.co"], body: "x" }, { ...reply, subject: "RE: Quote" }), /Subject: RE: Quote\r\n/);
  assert.throws(() => buildMessage({ email: "me@x.io" }, { to: ["a@b.co"], body: "x" }), /needs a subject/);
});

test("reads the text of a message, falling back to its HTML", () => {
  const data = (text) => Buffer.from(text).toString("base64url");
  const plain = { mimeType: "multipart/mixed", parts: [
    { mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: data("Olá there") } }, { mimeType: "text/html", body: { data: data("<p>ignored</p>") } }] },
    { mimeType: "application/pdf", filename: "quote.pdf", body: { attachmentId: "x" } },
  ] };
  assert.deepEqual(bodyOf(plain), { text: "Olá there", files: ["quote.pdf"] });
  assert.equal(bodyOf({ mimeType: "text/html", body: { data: data("<style>p{}</style><p>Hi &amp; bye</p><p>Line&nbsp;2<br>3</p>") } }).text, "Hi & bye\nLine 2\n3");
  assert.equal(htmlToText("<script>alert(1)</script><div>a</div>"), "a");
});

test("busy copies: add what is missing, drop what is stale, never copy an account's own meeting", () => {
  const events = merge([
    normalise(ev("mine", at(9), at(10)), "work"),
    normalise(ev("other", at(11), at(12)), "personal"),
    normalise(ev("both", at(13), at(14)), "work"), normalise(ev("both", at(13), at(14)), "personal"),
    normalise(ev("free", at(15), at(16), { transparency: "transparent" }), "personal"),
    normalise(ev("kept", at(16), at(17)), "personal"),
  ]);
  const kept = events.find((e) => e.title === "kept");
  const copy = (id, key) => ({ id, extendedProperties: { private: { [COPY_MARKER]: "1", key } } });
  const plan = planCopies("work", events, [copy("c1", copyKey(kept)), copy("c2", "meeting-that-moved-or-was-cancelled")]);
  assert.deepEqual(plan.add.map((a) => a.event.title), ["other"]);
  assert.deepEqual(plan.remove.map((c) => c.id), ["c2"]);
  assert.equal(plan.kept, 1);
});

test("calendar data: clashes point at events, all-day events carry dates, unread calendars are passed on", () => {
  const at = (h, m = 0) => new Date(2026, 11, 17, h, m).getTime();
  const ev = (key, start, end, extra = {}) => ({ key, title: key, start, end, allDay: false, busy: true, tentative: false, location: "", link: "", accounts: ["a"], ...extra });
  const events = merge([
    ev("one", at(10), at(11)),
    ev("two", at(10, 30), at(11, 30), { accounts: ["b"] }),
    ev("lunch", at(13), at(14), { busy: false }),
    ev("trip", at(0), at(0) + 2 * 86_400_000, { allDay: true, busy: false }),
  ]);
  const unread = [{ alias: "c", reason: "sign in again" }];
  const data = calendarData({ events, unread, read: ["a", "b", "c"] }, { from: at(0), to: at(24), zone: "Europe/Dublin", settings: { working_hours: { start: "09:00", end: "18:00" } } });
  const byTitle = Object.fromEntries(data.events.map((e) => [e.title, e]));
  assert.deepEqual(data.clashes, [[byTitle.one.id, byTitle.two.id]]);
  assert.equal(byTitle.one.clash && byTitle.two.clash, true);
  assert.equal(byTitle.lunch.clash, false);
  assert.equal(byTitle.trip.first_day, "2026-12-17");
  assert.equal(byTitle.trip.last_day, "2026-12-18");
  assert.equal(byTitle.one.first_day, undefined);
  assert.deepEqual(data.unread, unread);
  assert.deepEqual(data.accounts, ["a", "b", "c"]);
  assert.equal(JSON.parse(JSON.stringify(data)).events.length, 4);
});
