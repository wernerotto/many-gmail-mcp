// The shared service, end to end on this computer, with a stand-in for Google.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash, randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { parseWhen, freeSlots } from "../src/calendar.mjs";
import { eventsFromIcs } from "../src/ics.mjs";
import { serviceApp } from "../src/service.mjs";
import { memoryBackend } from "../src/store.mjs";
import { withTenant } from "../src/tenant.mjs";

const SECRET = "test-service-secret-test-service-secret-0123";
const BASE = "http://localhost:8793";

/* ---------- a stand-in for Google ---------- */
const grants = new Map(); // code -> { sub, email, scope, refresh }
const byAccess = new Map();
const revoked = [];
const realFetch = globalThis.fetch;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
globalThis.fetch = async (input, init = {}) => {
  const url = String(input?.url || input);
  if (url === "https://p01-caldav.icloud.com/published/2/good") return new Response(icloudFile(), { status: 200, headers: { "content-type": "text/calendar" } });
  if (url.startsWith("https://p01-caldav.icloud.com/")) return new Response("gone", { status: 404 });
  if (url.startsWith("https://oauth2.googleapis.com/token")) {
    const body = new URLSearchParams(init.body);
    if (body.get("grant_type") === "refresh_token") return json({ access_token: `at-${body.get("refresh_token")}`, expires_in: 3600 });
    const g = grants.get(body.get("code"));
    if (!g) return json({ error: "invalid_grant" }, 400);
    byAccess.set(`at-${g.sub}`, g);
    return json({ access_token: `at-${g.sub}`, refresh_token: g.refresh, scope: g.scope, expires_in: 3600 });
  }
  if (url.startsWith("https://openidconnect.googleapis.com/v1/userinfo")) {
    const g = byAccess.get(String(init.headers.authorization).slice(7));
    return g ? json({ sub: g.sub, email: g.email }) : json({}, 401);
  }
  if (url.startsWith("https://oauth2.googleapis.com/revoke")) { revoked.push(new URLSearchParams(init.body).get("token")); return json({}); }
  if (url.includes("/calendars/primary?fields=timeZone")) return json({ timeZone: "America/New_York" });
  const dana = /sub-dana-(home|work)/.exec(String(init.headers?.authorization))?.[1];
  if (dana && url.includes("/users/me/calendarList")) {
    return json({ items: dana === "work" ? [{ id: "main", primary: true, accessRole: "owner", summary: "Work" }] : [{ id: "main", primary: true, accessRole: "owner", summary: "Dana" }, { id: "fam", accessRole: "writer", summary: "Family" }, { id: "hols", accessRole: "reader", summary: "Holidays" }] });
  }
  if (dana) {
    const id = /\/calendars\/([^/]+)\/events/.exec(url)?.[1];
    const key = `${dana}/${id}`;
    const mine = (danaCopies[key] ||= []);
    if (init.method === "DELETE") { const gone = decodeURIComponent(url.split("/events/")[1]); danaCopies[key] = mine.filter((c) => c.id !== gone); return new Response(null, { status: 204 }); }
    if (init.method === "POST") { const made = { id: `copy-${key}-${mine.length}-${Date.now()}`, ...JSON.parse(init.body) }; mine.push(made); return json(made); }
    if (url.includes("privateExtendedProperty")) return json({ items: mine });
    const real = { "home/main": ["Gym", 12], "home/fam": ["School play", 15], "work/main": ["Board", 17], "home/hols": ["Bank holiday", 9] }[key];
    const event = real && { id: `r-${key}`, summary: real[0], start: { dateTime: new Date(caraDay + real[1] * 3600000).toISOString() }, end: { dateTime: new Date(caraDay + (real[1] + 1) * 3600000).toISOString() } };
    return json({ items: [...(event ? [event] : []), ...mine] }); // Google returns our own entries too
  }
  if (url.includes("/users/me/calendarList")) return json({ items: [{ id: "main" }] });
  const cara = /sub-cara-(home|work)/.exec(String(init.headers?.authorization))?.[1];
  if (cara && url.includes("/calendars/primary/events")) {
    const mine = copies[cara];
    if (init.method === "DELETE") { const id = decodeURIComponent(url.split("/events/")[1]); copies[cara] = mine.filter((c) => c.id !== id); return new Response(null, { status: 204 }); }
    if (init.method === "POST") { const made = { id: `copy-${mine.length}-${Date.now()}`, ...JSON.parse(init.body) }; mine.push(made); return json(made); }
    return json({ items: mine });
  }
  if (cara && url.includes("/calendars/main/events")) return json({ items: cara === "home" ? [{ id: "c1", summary: "Secret plan", start: { dateTime: new Date(caraDay + 15 * 3600000).toISOString() }, end: { dateTime: new Date(caraDay + 16 * 3600000).toISOString() } }] : [] });
  if (url.includes("/calendars/main/events")) return json({ items: [{ id: "e1", summary: `Meeting of ${String(init.headers.authorization).slice(10)}`, start: { dateTime: "2026-12-17T15:00:00Z" }, end: { dateTime: "2026-12-17T16:00:00Z" } }] });
  if (url.startsWith("https://")) throw new Error(`unexpected call to ${url}`);
  return realFetch(input, init);
};

// Cara's one meeting is on the next working day after today, 15:00-16:00 UTC (10:00-11:00 in New York).
const copies = { home: [], work: [] };
const danaCopies = {};
let caraDay = Math.floor(Date.now() / 86400000) * 86400000 + 86400000;
while ([0, 6].includes(new Date(caraDay).getUTCDay())) caraDay += 86400000;

// An iCloud calendar as Apple publishes it: a dinner at 19:00 UTC and a dentist over the Gym, both on Cara's day.
const icsTime = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
const icloudFile = () => ["BEGIN:VCALENDAR", "VERSION:2.0",
  "BEGIN:VEVENT", "UID:dinner-1", `DTSTART:${icsTime(caraDay + 19 * 3600000)}`, `DTEND:${icsTime(caraDay + 20 * 3600000)}`, "SUMMARY:Dinner\\, at home", "END:VEVENT",
  "BEGIN:VEVENT", "UID:dentist-1", `DTSTART:${icsTime(caraDay + 12.5 * 3600000)}`, `DTEND:${icsTime(caraDay + 13 * 3600000)}`, "SUMMARY:Dentist", "END:VEVENT",
  "END:VCALENDAR"].join("\r\n");

/* ---------- a browser with a cookie jar ---------- */
function browser() {
  const jar = new Map();
  const go = async (path, { method = "GET", body } = {}) => {
    const res = await realFetch(path.startsWith("http") ? path : BASE + path, {
      method, redirect: "manual",
      headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
      body: body ? new URLSearchParams(body) : undefined,
    });
    for (const line of res.headers.getSetCookie()) { const [pair] = line.split(";"); const [k, v] = pair.split("="); if (v) jar.set(k, v); else jar.delete(k); }
    return { status: res.status, to: res.headers.get("location") || "", text: await res.text() };
  };
  /** Follows a redirect to Google as that person, granting `scope` (default: all asked). */
  const viaGoogle = async (step, who, scope) => {
    const ask = new URL(step.to);
    assert.equal(ask.origin, "https://accounts.google.com");
    const code = randomBytes(8).toString("hex");
    grants.set(code, { ...who, scope: scope ?? ask.searchParams.get("scope"), refresh: `refresh-${who.sub}-${code}` });
    return { ask, back: await go(`/google/callback?code=${code}&state=${encodeURIComponent(ask.searchParams.get("state"))}`) };
  };
  const csrf = (html) => /name="csrf" value="([^"]+)"/.exec(html)?.[1];
  return { jar, go, viaGoogle, csrf };
}

const anna = { sub: "sub-anna", email: "anna@example.com" };
const work = { sub: "sub-anna-work", email: "anna@work.example" };
const ben = { sub: "sub-ben", email: "ben@example.com" };

test("zones: a person's clock, not the server's, decides what a time means", () => {
  withTenant({ zone: "America/New_York" }, () => {
    assert.equal(parseWhen("2026-12-17T09:00"), Date.UTC(2026, 11, 17, 14, 0));
    assert.equal(parseWhen("2026-12-17"), Date.UTC(2026, 11, 17, 5, 0));
    assert.equal(parseWhen("2026-07-01", { endOfDay: true }), Date.UTC(2026, 6, 2, 4, 0));
    assert.equal(parseWhen("2026-12-17T09:00Z"), Date.UTC(2026, 11, 17, 9, 0));
    const slots = freeSlots([], { from: Date.UTC(2026, 11, 17, 0), to: Date.UTC(2026, 11, 18, 0), dayStart: "09:00", dayEnd: "17:00" });
    assert.deepEqual(slots.at(-1), { start: Date.UTC(2026, 11, 17, 14), end: Date.UTC(2026, 11, 17, 22) });
  });
  withTenant({ zone: "Asia/Kolkata" }, () => assert.equal(parseWhen("2026-12-17T09:00"), Date.UTC(2026, 11, 17, 3, 30)));
});

test("shared service: each person signs in, adds accounts and reaches only their own", async () => {
  const backend = memoryBackend();
  const server = serviceApp({ url: BASE, secret: SECRET, google: { id: "client-id", secret: "client-secret" }, backend }).listen(8793);
  try {
    assert.throws(() => serviceApp({ url: BASE, secret: "short", google: { id: "a", secret: "b" }, backend }), /at least 32/);
    for (const path of ["/", "/privacy", "/terms", "/health"]) assert.equal((await realFetch(BASE + path)).status, 200, path);
    assert.equal((await realFetch(`${BASE}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 401);

    // Anna signs in: that alone asks Google only who she is.
    const a = browser();
    let step = await a.go("/accounts");
    assert.match(step.to, /^\/signin\?next=/);
    step = await a.go(step.to);
    let g = await a.viaGoogle(step, anna);
    assert.equal(g.ask.searchParams.get("scope"), "openid email");
    assert.equal(g.back.to, "/accounts");
    let pageHtml = (await a.go("/accounts")).text;
    assert.match(pageHtml, /Signed in as anna@example\.com/);

    // A form without its token changes nothing.
    assert.equal((await a.go("/accounts/add", { method: "POST", body: { alias: "work" } })).status, 403);
    assert.equal((await browser().go("/accounts/add", { method: "POST", body: { alias: "work", csrf: a.csrf(pageHtml) } })).status, 403);

    // She adds an account: Google is asked for exactly what she chose.
    step = await a.go("/accounts/add", { method: "POST", body: { csrf: a.csrf(pageHtml), alias: "work", use_for: "clients, invoices", mail: "draft", calendar: "book" } });
    g = await a.viaGoogle(step, work);
    const asked = g.ask.searchParams.get("scope").split(" ");
    assert.ok(asked.some((s) => s.endsWith("/gmail.compose")) && asked.some((s) => s.endsWith("/calendar.events")) && !asked.some((s) => s.endsWith("/gmail.readonly")));
    assert.equal(g.ask.searchParams.get("access_type"), "offline");
    assert.equal(g.back.to, "/accounts");
    pageHtml = (await a.go("/accounts")).text;
    assert.match(pageHtml, /<strong>work<\/strong> · anna@work\.example · used for clients, invoices/);
    assert.match(pageHtml, /value="America\/New_York"/, "the time zone comes from her calendar");

    // Nothing readable is stored.
    const stored = [...backend.rows.entries()].flat().join(" ");
    assert.ok(!/refresh-|anna|example|sub-/.test(stored), "the stored record is encrypted and its id says nothing");

    // Google granting less than asked adds nothing, and the partial grant is withdrawn.
    step = await a.go("/accounts/add", { method: "POST", body: { csrf: a.csrf(pageHtml), alias: "home", mail: "send", read_mail: "1", calendar: "read" } });
    g = await a.viaGoogle(step, anna, "openid https://www.googleapis.com/auth/calendar.readonly");
    assert.equal(g.back.status, 400);
    assert.match(g.back.text, /did not grant everything/);
    assert.ok(revoked.some((t) => t.startsWith("refresh-sub-anna-")));
    assert.ok(!/<strong>home<\/strong>/.test((await a.go("/accounts")).text));

    // A sign-in started in another browser cannot be finished in this one.
    const other = browser();
    step = await other.go("/signin?next=/accounts");
    const stolen = new URL(step.to).searchParams.get("state");
    grants.set("c0de", { ...ben, scope: "openid email", refresh: "x" });
    assert.equal((await a.go(`/google/callback?code=c0de&state=${encodeURIComponent(stolen)}`)).status, 400);
    assert.equal((await a.go("/signin?next=//evil.example")).status, 302);

    // An assistant connects as Anna.
    const meta = await (await realFetch(`${BASE}/.well-known/oauth-authorization-server`)).json();
    const redirect = "http://localhost:9999/callback";
    const client = await (await realFetch(meta.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Check <b>app</b>", redirect_uris: [redirect], token_endpoint_auth_method: "none" }) })).json();
    const connect = async (who) => {
      const verifier = randomBytes(32).toString("base64url");
      const ask = new URL(meta.authorization_endpoint);
      ask.search = new URLSearchParams({ response_type: "code", client_id: client.client_id, redirect_uri: redirect, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "st8" });
      const first = await who.go(ask.href);
      assert.match(first.to, /^\/connect\?request=/);
      return { verifier, first };
    };
    const token = (body) => realFetch(meta.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: client.client_id, ...body }) });
    const finish = async (who, { verifier, first }) => {
      const consent = await who.go(first.to);
      assert.ok(consent.text.includes("&#60;b&#62;") && !consent.text.includes("<b>app"), "the app's name is escaped");
      const request = /name="request" value="([^"]+)"/.exec(consent.text)?.[1];
      const done = await who.go("/connect/approve", { method: "POST", body: { csrf: who.csrf(consent.text), request } });
      const back = new URL(done.to);
      assert.equal(back.searchParams.get("state"), "st8");
      const tokens = await (await token({ grant_type: "authorization_code", code: back.searchParams.get("code"), code_verifier: verifier, redirect_uri: redirect })).json();
      assert.ok(tokens.access_token && tokens.refresh_token);
      assert.equal((await token({ grant_type: "authorization_code", code: back.searchParams.get("code"), code_verifier: verifier, redirect_uri: redirect })).status, 400, "a code works once");
      return tokens;
    };
    const mcpFor = async (access) => {
      const mcp = new Client({ name: "check", version: "0" });
      await mcp.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { authorization: `Bearer ${access}` } } }));
      return mcp;
    };
    const annaTokens = await finish(a, await connect(a));
    let mcp = await mcpFor(annaTokens.access_token);
    assert.equal(mcp.getServerVersion().title, "One Calendar by Lutenant");
    assert.equal((await mcp.listTools()).tools.length, 11);
    let list = (await mcp.callTool({ name: "list_accounts", arguments: {} })).content[0].text;
    assert.match(list, /^work: anna@work\.example, used for clients, invoices - draft mail only, no mail reading, see calendar and book - connected$/);
    const view = (await mcp.callTool({ name: "calendar_view", arguments: { start: "2026-12-17", end: "2026-12-17" } })).content[0].text;
    assert.match(view, /times in America\/New_York/);
    assert.match(view, /10:00-11:00 {2}Meeting of refresh-sub-anna-work/, "15:00 UTC is 10:00 in her zone, read with her own sign-in");
    const refused = (await mcp.callTool({ name: "search_mail", arguments: { query: "" } })).content[0].text;
    assert.match(refused, /switch on reading mail for an account at http:\/\/localhost:8793\/accounts/);
    await mcp.close();

    // Ben is someone else: no accounts means nothing to allow, and later he sees only his own.
    const b = browser();
    const pending = await connect(b);
    step = await b.go(pending.first.to); // not signed in yet
    g = await b.viaGoogle(await b.go(step.to), ben);
    let consent = await b.go(g.back.to);
    assert.match(consent.text, /No Google accounts yet/);
    assert.ok(!consent.text.includes('action="/connect/approve"'));
    const manage = /href="(\/accounts\?back=[^"]+)"/.exec(consent.text)[1].replace(/&#38;/g, "&");
    pageHtml = (await b.go(manage)).text;
    step = await b.go("/accounts/add", { method: "POST", body: { csrf: b.csrf(pageHtml), back: /name="back" value="([^"]*)"/.exec(pageHtml)[1].replace(/&#38;/g, "&"), alias: "me", mail: "off", calendar: "read" } });
    g = await b.viaGoogle(step, ben);
    assert.match(g.back.to, /^\/accounts\?back=/);
    const benTokens = await finish(b, pending);
    mcp = await mcpFor(benTokens.access_token);
    list = (await mcp.callTool({ name: "list_accounts", arguments: {} })).content[0].text;
    assert.match(list, /^me: ben@example\.com - no sending, no mail reading, see calendar - connected$/);
    assert.ok(!list.includes("anna"));
    await mcp.close();

    // Anna disconnects every assistant: her tokens stop, Ben's carry on.
    pageHtml = (await a.go("/accounts")).text;
    await a.go("/signout-everywhere", { method: "POST", body: { csrf: a.csrf(pageHtml) } });
    const call = (access) => realFetch(`${BASE}/mcp`, { method: "POST", headers: { authorization: `Bearer ${access}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) });
    assert.equal((await call(annaTokens.access_token)).status, 401);
    assert.equal((await token({ grant_type: "refresh_token", refresh_token: annaTokens.refresh_token })).status, 400);
    assert.equal((await call(benTokens.access_token)).status, 200);
    assert.match((await a.go("/accounts")).text, /Signed in as anna/, "her own browser stays signed in");

    // Removing an account withdraws it at Google; deleting erases the record.
    pageHtml = (await a.go("/accounts")).text;
    await a.go("/accounts/remove", { method: "POST", body: { csrf: a.csrf(pageHtml), alias: "work" } });
    assert.ok(revoked.some((t) => t.startsWith("refresh-sub-anna-work-")));
    const before = backend.rows.size;
    pageHtml = (await b.go("/accounts")).text;
    const gone = await b.go("/delete", { method: "POST", body: { csrf: b.csrf(pageHtml), sure: "1" } });
    assert.match(gone.text, /Your record is deleted/);
    assert.equal(backend.rows.size, before - 1);
    assert.ok(revoked.some((t) => t.startsWith("refresh-sub-ben-")));
    assert.equal((await call(benTokens.access_token)).status, 401);
    assert.match((await b.go("/accounts")).to, /^\/signin/);
  } finally { server.close(); }
});

test("week page: one grid for every account, clashes marked, drawn in the person's zone", async () => {
  const { weekOf, calendarPage } = await import("../src/service-calendar.mjs");
  const zone = "Europe/Dublin";
  const week = weekOf("2026-12-17", zone);
  assert.equal(week.date, "2026-12-14", "the week starts on Monday");
  assert.equal(week.prev, "2026-12-07");
  assert.equal(week.next, "2026-12-21");
  assert.equal(week.to - week.from, 7 * 24 * 3600000);
  assert.equal(weekOf("not a date", zone, Date.UTC(2026, 11, 20, 23, 30)).date, "2026-12-14", "a bad date means this week");

  const at = (d, h, mi = 0) => Date.UTC(2026, 11, d, h, mi);
  const event = (title, start, end, accounts, extra = {}) => ({ title, start, end, all_day: false, busy: true, tentative: false, clash: false, accounts, location: "", link: "", ...extra });
  const data = {
    from: week.from, to: week.to, zone, generated: 0, working_hours: { start: "09:00", end: "18:00" }, accounts: ["home", "work"], unread: [{ alias: "old", reason: "x" }],
    events: [
      event("Coaching <call>", at(16, 10), at(16, 11), ["home"], { clash: true }),
      event("Sales call", at(16, 10, 30), at(16, 11, 30), ["work"], { clash: true, link: "https://calendar.google.com/x" }),
      event("Late dinner", at(18, 21), at(18, 22, 30), ["home"], { busy: false }),
      { ...event("Holiday", at(17, 0), at(19, 0), ["home"]), all_day: true, first_day: "2026-12-17", last_day: "2026-12-18" },
    ],
    clashes: [[0, 1]],
  };
  const html = calendarPage(data, week, { email: "anna@example.com" });
  assert.match(html, /1 double booking this week/);
  assert.match(html, /Coaching &#60;call&#62;/, "titles are escaped");
  assert.ok(!html.includes("<call>"));
  assert.equal(html.match(/class="ev clash"/g).length, 2);
  assert.match(html, /--l:50\.00%;--w:50\.00%/, "overlapping meetings sit side by side");
  assert.match(html, /class="ev free"/);
  assert.match(html, /22:00<\/i>/, "the grid stretches to hold a late meeting");
  assert.equal(html.match(/<b>Holiday<\/b>/g).length, 2, "an all-day event shows on each of its days");
  assert.match(html, /could not be read: old/);
  assert.match(html, /href="\/calendar\?week=2026-12-07"/);
  assert.match(calendarPage({ ...data, events: [], clashes: [], unread: [] }, week), /No double bookings this week/);
});

test("busy blocks and the free-time link: private entries in the other calendar, free time and nothing else in public", async () => {
  const backend = memoryBackend();
  const B = "http://localhost:8794";
  const server = serviceApp({ url: B, secret: SECRET, google: { id: "client-id", secret: "client-secret" }, backend }).listen(8794);
  const c = browser();
  const go = (path, options) => c.go(path.startsWith("http") ? path : B + path, options);
  const post = async (path, body) => go(path, { method: "POST", body: { csrf: c.csrf((await go("/accounts")).text), ...body } });
  try {
    const add = async (alias, who) => {
      const step = await post("/accounts/add", { alias, mail: "off", calendar: "book" });
      await c.viaGoogle(step, who);
    };
    // viaGoogle goes through BASE; point it at this server instead.
    c.viaGoogle = async (step, who) => {
      const ask = new URL(step.to);
      const code = randomBytes(8).toString("hex");
      grants.set(code, { ...who, scope: ask.searchParams.get("scope"), refresh: `refresh-${who.sub}-${code}` });
      return { back: await go(`/google/callback?code=${code}&state=${encodeURIComponent(ask.searchParams.get("state"))}`) };
    };
    const g = await c.viaGoogle(await go((await go("/accounts")).to), { sub: "sub-cara", email: "cara@example.com" });
    assert.equal(g.back.to, "/accounts");

    // One account is not enough for busy blocks.
    await add("home", { sub: "sub-cara-home", email: "cara@home.example" });
    assert.match((await go("/accounts")).text, /needs two calendars/);
    assert.equal((await post("/busy", { do: "sync" })).status, 400);
    await add("work", { sub: "sub-cara-work", email: "cara@work.example" });

    // A form without its token changes nothing.
    assert.equal((await go("/busy", { method: "POST", body: { do: "sync" } })).status, 403);
    assert.equal((await go("/share", { method: "POST", body: { do: "save" } })).status, 403);

    // Preview changes nothing; updating adds one private "Busy" entry where the meeting is not.
    let out = await post("/busy", { do: "preview" });
    assert.match(out.text, /Preview: nothing was changed/);
    assert.match(out.text, /work: 1 would be added, 0 would be removed, 0 already in place/);
    assert.match(out.text, /home: 0 would be added/);
    assert.equal(copies.work.length + copies.home.length, 0);
    out = await post("/busy", { do: "sync" });
    assert.match(out.text, /Busy blocks updated/);
    assert.match(out.text, /Last updated/);
    assert.equal(copies.home.length, 0);
    assert.equal(copies.work.length, 1);
    assert.equal(copies.work[0].summary, "Busy");
    assert.equal(copies.work[0].visibility, "private");
    assert.ok(!JSON.stringify(copies.work[0]).includes("Secret"), "the entry says nothing about the meeting");
    assert.match((await post("/busy", { do: "sync" })).text, /work: 0 added, 0 removed, 1 already in place/);
    assert.equal(copies.work.length, 1);

    // The free-time link: anyone holding it sees free time in her zone, and nothing else.
    assert.equal((await realFetch(`${B}/free/${"a".repeat(20)}`)).status, 404);
    assert.equal((await realFetch(`${B}/free/nope`)).status, 404);
    await post("/share", { do: "save", name: "Cara <b>", days: "7", minutes: "30" });
    const link = () => go("/accounts").then((r) => /href="(\/free\/[A-Za-z0-9_-]{20})"/.exec(r.text)?.[1]);
    const first = await link();
    assert.ok(first);
    let res = await realFetch(B + first);
    let page = await res.text();
    assert.equal(res.status, 200);
    assert.match(res.headers.get("x-robots-tag"), /noindex/);
    assert.match(page, /Cara &#60;b&#62;'s free time/);
    assert.match(page, /America\/New_York/);
    assert.match(page, /09:00–10:00/, "free before the meeting");
    assert.match(page, /11:00–18:00/, "and after it");
    assert.ok(!/Secret|cara@|home|work\.example/.test(page), "no titles, accounts or addresses");
    const stored = [...backend.rows.entries()].flat().join(" ");
    assert.ok(!stored.includes(first.slice(6)), "the link is not stored where it can be read");

    // A new link stops the old one; switching off stops it altogether.
    await post("/share", { do: "new", name: "Cara", days: "14", minutes: "60" });
    const second = await link();
    assert.notEqual(second, first);
    assert.equal((await realFetch(B + first)).status, 404);
    assert.equal((await realFetch(B + second)).status, 200);
    await post("/share", { do: "off" });
    assert.equal((await realFetch(B + second)).status, 404);
    assert.equal(await link(), undefined);

    // Removing takes out only what this service put in; deleting the record ends the link too.
    assert.match((await post("/busy", { do: "remove" })).text, /work: 1 busy blocks removed/);
    assert.equal(copies.work.length, 0);
    await post("/share", { do: "save" });
    const third = await link();
    const before = backend.rows.size;
    await post("/delete", { sure: "1" });
    assert.equal(backend.rows.size, before - 2, "her record and the link's pointer both go");
    assert.equal((await realFetch(B + third)).status, 404);
  } finally { server.close(); copies.home = []; copies.work = []; }
});

test("shared calendars: a family calendar shows in the week and receives busy blocks, by choice only", async () => {
  const backend = memoryBackend();
  const B = "http://localhost:8795";
  const server = serviceApp({ url: B, secret: SECRET, google: { id: "client-id", secret: "client-secret" }, backend }).listen(8795);
  const c = browser();
  const go = (path, options) => c.go(path.startsWith("http") ? path : B + path, options);
  const post = async (path, body) => go(path, { method: "POST", body: new URLSearchParams([["csrf", c.csrf((await go("/accounts")).text)], ...body]) });
  const viaGoogle = async (step, who) => {
    const ask = new URL(step.to);
    const code = randomBytes(8).toString("hex");
    grants.set(code, { ...who, scope: ask.searchParams.get("scope"), refresh: `refresh-${who.sub}-${code}` });
    return go(`/google/callback?code=${code}&state=${encodeURIComponent(ask.searchParams.get("state"))}`);
  };
  const week = `/calendar?week=${new Date(caraDay).toISOString().slice(0, 10)}`;
  const titles = (key) => (danaCopies[key] || []).map((x) => x.summary);
  try {
    await viaGoogle(await go((await go("/accounts")).to), { sub: "sub-dana", email: "dana@example.com" });
    await viaGoogle(await post("/accounts/add", [["alias", "home"], ["mail", "off"], ["calendar", "book"]]), { sub: "sub-dana-home", email: "dana@home.example" });
    await viaGoogle(await post("/accounts/add", [["alias", "work"], ["mail", "off"], ["calendar", "book"]]), { sub: "sub-dana-work", email: "dana@work.example" });

    // A calendar that is only shared with her is left out until she chooses it.
    let page = (await go(week)).text;
    assert.match(page, /Gym/);
    assert.match(page, /Board/);
    assert.ok(!page.includes("School play"));
    assert.equal((await go("/accounts/calendars?alias=nobody")).to, "/accounts");

    // The chooser lists every calendar; only one she can add to may receive busy blocks.
    page = (await go("/accounts/calendars?alias=home")).text;
    assert.match(page, /Family/);
    assert.match(page, /Holidays/);
    assert.equal(page.match(/name="busy"/g).length, 1);
    assert.equal((await go("/accounts/calendars", { method: "POST", body: { alias: "home", show: "fam" } })).status, 403);
    await post("/accounts/calendars", [["alias", "home"], ["show", "fam"], ["busy", "fam"], ["busy", "hols"], ["busy", "made-up"], ["busy_name", "Dana"]]);
    page = (await go("/accounts")).text;
    assert.match(page, /\+ Family/);
    assert.match(page, /home \(Family\)/);
    assert.ok(!page.includes("home (Holidays)"), "a read-only calendar is never written to");

    // The family's event is now in her week, named, and counts as her time.
    page = (await go(week)).text;
    assert.match(page, /School play/);
    assert.match(page, /home, Family/);
    assert.ok(!page.includes("Bank holiday"));

    // Busy blocks: her other account learns of the family event, and the family learns of her meetings.
    page = (await post("/busy", [["do", "sync"]])).text;
    assert.match(page, /home: 1 added/);
    assert.match(page, /work: 2 added/);
    assert.match(page, /home \(Family\): 2 added, 0 removed, 0 already in place/);
    assert.deepEqual(titles("home/fam"), ["Dana busy", "Dana busy"]);
    assert.deepEqual(titles("work/main").length, 0);
    assert.deepEqual(titles("work/primary"), ["Busy", "Busy"]);
    assert.ok(!JSON.stringify(danaCopies["home/fam"]).match(/Gym|Board/), "the family sees times, not titles, until she chooses names");
    assert.equal((danaCopies["home/hols"] || []).length, 0);
    page = (await post("/busy", [["do", "sync"]])).text;
    assert.match(page, /home \(Family\): 0 added, 0 removed, 2 already in place/);
    assert.ok(!(await go(week)).text.includes("Dana busy"), "her own blocks are not shown as meetings");

    // Meeting names: switched on, every block is replaced by one carrying the meeting's name; off puts "Busy" back.
    assert.match((await go("/accounts")).text, /Meeting names: off/);
    page = (await post("/busy", [["do", "names-on"]])).text;
    assert.match(page, /now carry meeting names/);
    assert.match(page, /Meeting names: on/);
    assert.match(page, /home \(Family\): 2 added, 2 removed, 0 already in place/);
    assert.deepEqual(titles("home/fam").sort(), ["Dana: Board", "Dana: Gym"]);
    assert.equal(titles("work/primary").length, 2);
    assert.ok(!titles("work/primary").includes("Busy"));
    assert.ok(danaCopies["home/fam"].every((c) => c.visibility === "private" && !c.location && !c.description));
    assert.match((await post("/busy", [["do", "sync"]])).text, /home \(Family\): 0 added, 0 removed, 2 already in place/);
    assert.ok(!(await go(week)).text.includes("Dana: Gym"), "named blocks are not shown as meetings either");
    page = (await post("/busy", [["do", "names-off"]])).text;
    assert.match(page, /Meeting names: off/);
    assert.deepEqual(titles("home/fam"), ["Dana busy", "Dana busy"]);
    assert.deepEqual(titles("work/primary"), ["Busy", "Busy"]);

    // Adding the account again keeps the choice; unticking takes her blocks out of the family calendar.
    await viaGoogle(await post("/accounts/add", [["alias", "home"], ["mail", "off"], ["calendar", "book"]]), { sub: "sub-dana-home", email: "dana@home.example" });
    assert.match((await go("/accounts")).text, /home \(Family\)/);
    await post("/accounts/calendars", [["alias", "home"]]);
    assert.equal(danaCopies["home/fam"].length, 0);
    page = (await go("/accounts")).text;
    assert.ok(!page.includes("Family"));
    assert.ok(!(await go(week)).text.includes("School play"));
  } finally { server.close(); for (const key of Object.keys(danaCopies)) delete danaCopies[key]; }
});

test("automatic busy blocks: only for people who switch it on, only with the scheduler's key", async () => {
  const backend = memoryBackend();
  const B = "http://localhost:8796";
  const KEY = "task-key-task-key-task-key-task-key-0123";
  const server = serviceApp({ url: B, secret: SECRET, google: { id: "client-id", secret: "client-secret" }, backend, taskKey: KEY }).listen(8796);
  const c = browser();
  const go = (path, options) => c.go(path.startsWith("http") ? path : B + path, options);
  const post = async (path, body) => go(path, { method: "POST", body: { csrf: c.csrf((await go("/accounts")).text), ...body } });
  const viaGoogle = async (step, who) => {
    const ask = new URL(step.to);
    const code = randomBytes(8).toString("hex");
    grants.set(code, { ...who, scope: ask.searchParams.get("scope"), refresh: `refresh-${who.sub}-${code}` });
    return go(`/google/callback?code=${code}&state=${encodeURIComponent(ask.searchParams.get("state"))}`);
  };
  const task = (key) => realFetch(`${B}/tasks/busy`, { method: "POST", headers: key ? { "x-task-key": key } : {} });
  try {
    assert.equal((await task()).status, 404);
    assert.equal((await task("wrong")).status, 404);
    await viaGoogle(await go((await go("/accounts")).to), { sub: "sub-dana", email: "dana@example.com" });
    await viaGoogle(await post("/accounts/add", { alias: "home", mail: "off", calendar: "book" }), { sub: "sub-dana-home", email: "dana@home.example" });
    await viaGoogle(await post("/accounts/add", { alias: "work", mail: "off", calendar: "book" }), { sub: "sub-dana-work", email: "dana@work.example" });

    // Off until she switches it on: a scheduled run touches nothing.
    assert.match((await go("/accounts")).text, /Automatic updates: off/);
    assert.deepEqual(await (await task(KEY)).json(), { people: 0, updated: 0, failed: 0, skipped: 0, left: 0 });
    assert.equal(Object.values(danaCopies).flat().length, 0);

    // Switching on updates at once; later runs repair what has changed.
    let page = (await post("/busy", { do: "auto-on" })).text;
    assert.match(page, /Automatic updates are on/);
    assert.match(page, /Automatic updates: on/);
    assert.equal(danaCopies["work/primary"].length, 1);
    danaCopies["work/primary"] = [];
    const run = await (await task(KEY)).json();
    assert.deepEqual([run.people, run.updated, run.failed], [1, 1, 0]);
    assert.equal(danaCopies["work/primary"].length, 1);
    assert.ok(!JSON.stringify(run).includes("dana"), "the run's answer names nobody");

    // Removing every block switches it off, so they do not come back.
    await post("/busy", { do: "remove" });
    assert.match((await go("/accounts")).text, /Automatic updates: off/);
    assert.equal((await (await task(KEY)).json()).people, 0);
    assert.equal(Object.values(danaCopies).flat().length, 0);

    // Switching off by hand, and deleting the record, both take her off the list.
    await post("/busy", { do: "auto-on" });
    await post("/busy", { do: "auto-off" });
    assert.equal((await (await task(KEY)).json()).people, 0);
    await post("/busy", { do: "auto-on" });
    await post("/delete", { sure: "1" });
    assert.equal((await (await task(KEY)).json()).people, 0);
  } finally { server.close(); for (const key of Object.keys(danaCopies)) delete danaCopies[key]; }
});

test("calendar files: repeating events, skipped and moved days, all-day and time zones", () => {
  const file = ["BEGIN:VCALENDAR",
    "BEGIN:VEVENT", "UID:w1", "DTSTART;TZID=Europe/Dublin:20260105T180000", "DTEND;TZID=Europe/Dublin:20260105T190000", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "EXDATE;TZID=Europe/Dublin:20261223T180000", "SUMMARY:Swim", "BEGIN:VALARM", "TRIGGER:-PT15M", "END:VALARM", "END:VEVENT",
    "BEGIN:VEVENT", "UID:w1", "RECURRENCE-ID;TZID=Europe/Dublin:20261221T180000", "DTSTART;TZID=Europe/Dublin:20261221T190000", "DTEND;TZID=Europe/Dublin:20261221T200000", "SUMMARY:Swim (late)", "END:VEVENT",
    "BEGIN:VEVENT", "UID:m1", "DTSTART;VALUE=DATE:20260101", "DTEND;VALUE=DATE:20260102", "RRULE:FREQ=MONTHLY;BYDAY=TU;BYSETPOS=-1", "SUMMARY:Bins", "END:VEVENT",
    "BEGIN:VEVENT", "UID:c1", "DTSTART:20261201T090000Z", "DURATION:PT30M", "RRULE:FREQ=DAILY;COUNT=3", "SUMMARY:Three", "END:VEVENT",
    "BEGIN:VEVENT", "UID:y1", "DTSTART;VALUE=DATE:20200622", "RRULE:FREQ=YEARLY", "SUMMARY:Birthday", "TRANSP:TRANSPARENT", "END:VEVENT",
    "BEGIN:VEVENT", "UID:x1", "DTSTART:20261222T100000Z", "DTEND:20261222T110000Z", "STATUS:CANCELLED", "SUMMARY:Called off", "END:VEVENT",
    "BEGIN:VEVENT", "UID:u1", "DTSTART;TZID=Europe/Dublin:20260101T080000", "DTEND;TZID=Europe/Dublin:20260101T083000", "RRULE:FREQ=WEEKLY;UNTIL=20260630T235959Z", "SUMMARY:Ended", "END:VEVENT",
    "END:VCALENDAR"].join("\r\n");
  withTenant({ zone: "Europe/Dublin" }, () => {
    const list = (from, to) => eventsFromIcs(file, "icloud", Date.parse(from), Date.parse(to)).sort((a, b) => a.start - b.start).map((e) => `${new Date(e.start).toISOString().slice(0, 16)} ${e.title}`);
    assert.deepEqual(list("2026-12-21T00:00Z", "2026-12-31T00:00Z"), ["2026-12-21T19:00 Swim (late)", "2026-12-28T18:00 Swim", "2026-12-29T00:00 Bins", "2026-12-30T18:00 Swim"]);
    assert.deepEqual(list("2026-11-30T00:00Z", "2026-12-06T00:00Z"), ["2026-11-30T18:00 Swim", "2026-12-01T09:00 Three", "2026-12-02T09:00 Three", "2026-12-02T18:00 Swim", "2026-12-03T09:00 Three"]);
    // In summer Dublin is an hour ahead of UTC; a yearly all-day event is there and marked free.
    const june = eventsFromIcs(file, "icloud", Date.parse("2026-06-22T00:00Z"), Date.parse("2026-06-23T00:00Z"));
    assert.equal(new Date(june.find((e) => e.title === "Swim").start).toISOString(), "2026-06-22T17:00:00.000Z");
    assert.deepEqual(june.filter((e) => e.title === "Birthday").map((e) => [e.allDay, e.busy]), [[true, false]]);
    assert.ok(list("2026-06-22T00:00Z", "2026-06-27T00:00Z").includes("2026-06-25T07:00 Ended"));
    assert.ok(!list("2026-07-01T00:00Z", "2026-07-10T00:00Z").some((l) => l.includes("Ended")));
    assert.throws(() => eventsFromIcs(file.replace("FREQ=DAILY;COUNT=3", "FREQ=HOURLY"), "icloud", 0, 1), /repeating event this tool cannot read/);
  });
});

test("calendar links: an iCloud calendar joins the week and the busy blocks, read-only, iCloud addresses only", async () => {
  const backend = memoryBackend();
  const B = "http://localhost:8797";
  const server = serviceApp({ url: B, secret: SECRET, google: { id: "client-id", secret: "client-secret" }, backend }).listen(8797);
  const c = browser();
  const go = (path, options) => c.go(path.startsWith("http") ? path : B + path, options);
  const post = async (path, body) => go(path, { method: "POST", body: new URLSearchParams([["csrf", c.csrf((await go("/accounts")).text)], ...body]) });
  const viaGoogle = async (step, who) => {
    const ask = new URL(step.to);
    const code = randomBytes(8).toString("hex");
    grants.set(code, { ...who, scope: ask.searchParams.get("scope"), refresh: `refresh-${who.sub}-${code}` });
    return go(`/google/callback?code=${code}&state=${encodeURIComponent(ask.searchParams.get("state"))}`);
  };
  const week = `/calendar?week=${new Date(caraDay).toISOString().slice(0, 10)}`;
  const good = "webcal://p01-caldav.icloud.com/published/2/good";
  try {
    await viaGoogle(await go((await go("/accounts")).to), { sub: "sub-erin", email: "erin@example.com" });
    await viaGoogle(await post("/accounts/add", [["alias", "home"], ["mail", "off"], ["calendar", "book"]]), { sub: "sub-dana-home", email: "erin@home.example" });
    assert.match((await go("/accounts")).text, /This needs two calendars/);

    // Only iCloud addresses, only links that work, only with the page's own form.
    for (const bad of ["https://example.com/cal.ics", "https://icloud.com.evil.example/x", "http://p01-caldav.icloud.com/published/2/good", "https://169.254.169.254/latest", "not a link"]) {
      assert.equal((await post("/links/add", [["alias", "icloud"], ["link", bad]])).status, 400, bad);
    }
    let page = (await post("/links/add", [["alias", "icloud"], ["link", "webcal://p01-caldav.icloud.com/published/2/gone"]])).text;
    assert.match(page, /could not be read: the link answered 404/);
    assert.match((await post("/links/add", [["alias", "home"], ["link", good]])).text, /used twice/);
    assert.equal((await go("/links/add", { method: "POST", body: { alias: "icloud", link: good } })).status, 403);
    assert.equal([...backend.rows.values()].length > 0 && (await go("/accounts")).text.includes("0 of 5"), true);

    assert.equal((await post("/links/add", [["alias", "icloud"], ["link", good]])).to, "/accounts#links");
    page = (await go("/accounts")).text;
    assert.match(page, /<strong>icloud<\/strong> · iCloud calendar link/);
    assert.ok(!page.includes("published/2/good"), "the link is never shown again");
    assert.ok(![...backend.rows.values()].some((row) => JSON.stringify(row).includes("published/2/good")), "and is stored encrypted");

    // Its events are in the week, and the dentist clashes with the Gym in Google.
    page = (await go(week)).text;
    assert.match(page, /Dinner, at home/);
    assert.match(page, /Dentist/);
    assert.match(page, /clashes with another meeting/);

    // One Google account and one link are enough for busy blocks: Google learns of both iCloud events.
    page = (await post("/busy", [["do", "sync"]])).text;
    assert.match(page, /home: 2 added, 0 removed, 0 already in place/);
    assert.deepEqual((danaCopies["home/primary"] || []).map((x) => x.summary), ["Busy", "Busy"]);
    assert.match((await post("/busy", [["do", "sync"]])).text, /home: 0 added, 0 removed, 2 already in place/);

    // Removing the link takes its events out of the week; the next update takes the blocks away.
    await post("/links/remove", [["alias", "icloud"]]);
    assert.ok(!(await go(week)).text.includes("Dentist"));
  } finally { server.close(); for (const key of Object.keys(danaCopies)) delete danaCopies[key]; }
});

test("the week link: the whole week for whoever holds it, read-only, until it is replaced or switched off", async () => {
  const backend = memoryBackend();
  const B = "http://localhost:8798";
  const server = serviceApp({ url: B, secret: SECRET, google: { id: "client-id", secret: "client-secret" }, backend }).listen(8798);
  const c = browser();
  const go = (path, options) => c.go(path.startsWith("http") ? path : B + path, options);
  const post = async (path, body) => go(path, { method: "POST", body: new URLSearchParams([["csrf", c.csrf((await go("/accounts")).text)], ...body]) });
  const viaGoogle = async (step, who) => {
    const ask = new URL(step.to);
    const code = randomBytes(8).toString("hex");
    grants.set(code, { ...who, scope: ask.searchParams.get("scope"), refresh: `refresh-${who.sub}-${code}` });
    return go(`/google/callback?code=${code}&state=${encodeURIComponent(ask.searchParams.get("state"))}`);
  };
  const stranger = async (path) => { const res = await realFetch(B + path, { redirect: "manual" }); return { status: res.status, text: await res.text(), robots: res.headers.get("x-robots-tag") }; };
  const linkOf = (html) => /\/week\/([A-Za-z0-9_-]{20})/.exec(html)?.[1];
  const day = new Date(caraDay).toISOString().slice(0, 10);
  try {
    await viaGoogle(await go((await go("/accounts")).to), { sub: "sub-finn", email: "finn@example.com" });
    await viaGoogle(await post("/accounts/add", [["alias", "home"], ["mail", "off"], ["calendar", "read"]]), { sub: "sub-dana-home", email: "finn@home.example" });
    assert.ok(!linkOf((await go("/accounts")).text), "no link until asked for");
    assert.equal((await go("/share-week", { method: "POST", body: { do: "save" } })).status, 403);

    await post("/share-week", [["do", "save"], ["name", "Finn <b>"]]);
    const token = linkOf((await go("/accounts")).text);
    assert.ok(token);

    // Someone with no sign-in sees the meetings by name, and moves between weeks on the same link.
    let page = await stranger(`/week/${token}?week=${day}`);
    assert.equal(page.status, 200);
    assert.equal(page.robots, "noindex, nofollow");
    assert.match(page.text, /Gym/);
    assert.match(page.text, /Finn &#60;b&#62;&#39;s week/);
    assert.match(page.text, new RegExp(`href="/week/${token}\\?week=\\d{4}-\\d{2}-\\d{2}"`));
    assert.ok(!page.text.includes('href="/calendar?week='));
    assert.ok(!page.text.includes("finn@"), "no addresses");
    assert.ok(!page.text.includes("refresh-"), "no sign-ins");

    // Guesses, and the other kind of link, open nothing.
    assert.equal((await stranger(`/week/${"a".repeat(20)}`)).status, 404);
    assert.equal((await stranger("/week/short")).status, 404);
    assert.equal((await stranger(`/free/${token}`)).status, 404);

    // A new link stops the old one; switching off stops it altogether.
    await post("/share-week", [["do", "new"], ["name", "Finn"]]);
    const second = linkOf((await go("/accounts")).text);
    assert.notEqual(second, token);
    assert.equal((await stranger(`/week/${token}`)).status, 404);
    assert.equal((await stranger(`/week/${second}`)).status, 200);
    await post("/share-week", [["do", "off"]]);
    assert.equal((await stranger(`/week/${second}`)).status, 404);

    // Deleting the record leaves no way in.
    await post("/share-week", [["do", "save"]]);
    const third = linkOf((await go("/accounts")).text);
    await post("/delete", [["sure", "1"]]);
    assert.equal((await stranger(`/week/${third}`)).status, 404);
    assert.equal(backend.rows.size, 0);
  } finally { server.close(); for (const key of Object.keys(danaCopies)) delete danaCopies[key]; }
});
