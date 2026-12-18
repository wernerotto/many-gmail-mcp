// The shared service: the same tools, for anyone, each person on their own Google accounts.
//
// A person signs in with Google (that only says who they are), adds up to five Google
// accounts on the accounts page, choosing what each may do, and connects an assistant, which
// gets a token tied to that person. Every request then runs with that person's record and
// nobody else's. Records are stored encrypted; clients, codes and tokens are signed values.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { InvalidGrantError, InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import { busyTargets, calendarChoice, calendarData, listCalendars, readAll, removeCopiesFrom, syncBusyCopies } from "./calendar.mjs";
import { HubError, MAX_ACCOUNTS, MAX_LINKS, calendarMode, checkConfig, linkUrl, loadConfig, mailMode, readsMail, sources } from "./config.mjs";
import { TOKEN_URL, scopesFor } from "./google.mjs";
import { signer } from "./hosted.mjs";
import { linkEvents } from "./ics.mjs";
import { createServer } from "./server.mjs";
import { calendarPage, weekOf } from "./service-calendar.mjs";
import { SHARE_DAYS, SHARE_MINUTES, freeDays, freePage, shareChoices } from "./service-share.mjs";
import { BRAND, COLOURS, esc, home, icon, notice, page, privacy, terms } from "./service-pages.mjs";
import { firestoreBackend, memoryBackend, userId, userStore } from "./store.mjs";
import { withTenant } from "./tenant.mjs";
import { validZone } from "./zone.mjs";

const MINUTE = 60;
const DAY = 86_400;
const ACCESS_TTL = 60 * MINUTE;
const REFRESH_TTL = 60 * DAY;
const CODE_TTL = 5 * MINUTE;
const REQUEST_TTL = 30 * MINUTE; // long enough to add an account on the way
const SESSION_TTL = 8 * 60 * MINUTE;
const CLIENT_TTL = 3650 * DAY;
const CALLS_PER_MINUTE = 240; // per person
const BUSY_DAYS = 28; // how far ahead busy blocks are kept
const FREE_CACHE = 5 * 60_000; // a shared free-time page is worked out at most this often
const AUTO_LIST = "auto-busy"; // the record listing who switched on automatic busy blocks
const AUTO_BUDGET = 240_000; // one scheduled run stops starting new people after this long

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_USER = "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_REVOKE = "https://oauth2.googleapis.com/revoke";
const GOOGLE_PRIMARY = "https://www.googleapis.com/calendar/v3/calendars/primary?fields=timeZone";

const now = () => Math.floor(Date.now() / 1000);
const hash = (text) => createHash("sha256").update(String(text ?? "")).digest("base64url");

const cookies = (req) => Object.fromEntries(String(req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).filter((p) => p.length === 2));
/** A path on this site, never another site. */
const local = (path, fallback = "/accounts") => (typeof path === "string" && /^\/(?![/\\])/.test(path) ? path : fallback);

const MAIL = { send: "send and draft mail", draft: "draft mail only", off: "no mail" };
const CALENDAR = { book: "see the calendar and book", read: "see the calendar", off: "no calendar" };
const can = (a) => [MAIL[mailMode(a)], readsMail(a) ? "read mail" : null, CALENDAR[calendarMode(a)]].filter(Boolean).join(", ");

/** The whole web app, without listening. */
export function serviceApp({ url, secret, google, backend, taskKey }) {
  if (!secret || secret.length < 32) throw new Error("The service secret must be at least 32 random characters.");
  if (!google?.id || !google?.secret) throw new Error("The service needs a Google OAuth web client (id and secret).");
  const base = new URL(url);
  const origin = base.origin;
  const mcpUrl = new URL("/mcp", base);
  const secure = base.protocol === "https:";
  const { seal, open } = signer(`one-calendar\n${secret}`);
  const users = userStore(backend, secret);

  /* ---------- people ---------- */

  const tenantFor = (user) => ({
    id: user.id,
    config: { accounts: user.accounts.map(({ refresh_token: _kept, ...account }) => account), links: user.links || [], settings: user.settings || {} },
    tokens: Object.fromEntries(user.accounts.map((a) => [a.alias, { email: a.email, refresh_token: a.refresh_token }])),
    client: { id: google.id, secret: google.secret },
    zone: user.zone || "UTC",
    manageUrl: `${origin}/accounts`,
    brand: BRAND,
  });

  const setCookie = (res, name, value, maxAge) => res.append("Set-Cookie", `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`);
  const startSession = (res, user) => setCookie(res, "s", seal("session", { u: user.id, tv: user.tv }, SESSION_TTL), SESSION_TTL);

  /** The signed-in person, or null. */
  async function me(req) {
    const session = open("session", cookies(req).s);
    const user = session && (await users.get(session.u));
    return user && user.tv === session.tv ? user : null;
  }
  const csrfFor = (user) => seal("csrf", { u: user.id }, 2 * 60 * MINUTE);

  /** For a form post: the signed-in person, or null after answering with an error page. */
  async function poster(req, res) {
    const user = await me(req);
    if (!user || open("csrf", req.body?.csrf)?.u !== user.id) {
      res.status(403).type("html").send(notice("That page has expired", "Go back to your accounts and try again.", "err"));
      return null;
    }
    return user;
  }

  async function revoke(refreshToken) {
    if (!refreshToken) return;
    await fetch(GOOGLE_REVOKE, { method: "POST", body: new URLSearchParams({ token: refreshToken }), signal: AbortSignal.timeout(10_000) }).catch(() => {});
  }

  /* ---------- Google sign-in ---------- */

  function toGoogle(res, { scopes, state, offline }) {
    const nonce = randomUUID();
    setCookie(res, "n", nonce, 10 * MINUTE);
    const go = new URL(GOOGLE_AUTH);
    go.search = new URLSearchParams({
      client_id: google.id,
      redirect_uri: `${origin}/google/callback`,
      response_type: "code",
      scope: scopes.join(" "),
      state: seal("gstate", { ...state, n: hash(nonce) }, 10 * MINUTE),
      ...(offline ? { access_type: "offline", prompt: "consent select_account" } : { prompt: "select_account" }),
    });
    res.redirect(302, go.href);
  }

  async function fromGoogle(code) {
    const res = await fetch(TOKEN_URL, { method: "POST", body: new URLSearchParams({ code, client_id: google.id, client_secret: google.secret, redirect_uri: `${origin}/google/callback`, grant_type: "authorization_code" }), signal: AbortSignal.timeout(15_000) });
    const token = await res.json().catch(() => ({}));
    if (!res.ok || !token.access_token) throw new HubError("Google did not complete the sign-in. Please try again.");
    const who = await (await fetch(GOOGLE_USER, { headers: { authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(15_000) })).json().catch(() => ({}));
    if (!who.sub || !who.email) throw new HubError("Google did not say which account signed in. Please try again.");
    return { token, who };
  }

  /* ---------- the assistant's side (OAuth for the connector) ---------- */

  const usedCodes = new Map(); // code id -> expiry; best effort, cleared on restart
  const tokensFor = (clientId, user) => ({
    access_token: seal("access", { c: clientId, u: user.id, tv: user.tv }, ACCESS_TTL),
    token_type: "bearer",
    expires_in: ACCESS_TTL,
    refresh_token: seal("refresh", { c: clientId, u: user.id, tv: user.tv }, REFRESH_TTL),
  });
  /** The person a signed value belongs to, if they still exist and have not signed everything out. */
  async function holder(data) {
    const user = data && (await users.get(data.u));
    return user && user.tv === data.tv ? user : null;
  }

  const provider = {
    clientsStore: {
      getClient(id) {
        const data = open("client", id);
        return data ? { client_id: id, client_name: data.n, redirect_uris: data.r, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] } : undefined;
      },
      registerClient(meta) {
        const id = seal("client", { n: String(meta.client_name || "").slice(0, 80), r: meta.redirect_uris.map(String) }, CLIENT_TTL);
        return { ...meta, client_secret: undefined, client_secret_expires_at: undefined, token_endpoint_auth_method: "none", client_id: id, client_id_issued_at: now() };
      },
    },
    async authorize(client, params, res) {
      const request = seal("request", { c: client.client_id, r: params.redirectUri, ch: params.codeChallenge, s: params.state }, REQUEST_TTL);
      res.redirect(302, `/connect?request=${encodeURIComponent(request)}`);
    },
    async challengeForAuthorizationCode(client, code) {
      const data = open("code", code);
      if (!data || data.c !== client.client_id) throw new InvalidGrantError("The authorization code is not valid.");
      return data.ch;
    },
    async exchangeAuthorizationCode(client, code, _verifier, redirectUri) {
      const data = open("code", code);
      const user = data && data.c === client.client_id && !(redirectUri && redirectUri !== data.r) && !usedCodes.has(data.id) && (await holder(data));
      if (!user) throw new InvalidGrantError("The authorization code is not valid.");
      for (const [id, exp] of usedCodes) if (exp < now()) usedCodes.delete(id);
      usedCodes.set(data.id, data.exp);
      return tokensFor(client.client_id, user);
    },
    async exchangeRefreshToken(client, refreshToken) {
      const data = open("refresh", refreshToken);
      const user = data && data.c === client.client_id && (await holder(data));
      if (!user) throw new InvalidGrantError("The refresh token is not valid.");
      return tokensFor(client.client_id, user);
    },
    async verifyAccessToken(token) {
      const data = open("access", token);
      if (!data) throw new InvalidTokenError("The access token is not valid.");
      return { token, clientId: data.c, scopes: [], expiresAt: data.exp, extra: { u: data.u, tv: data.tv } };
    },
  };

  /* ---------- pages ---------- */

  const when = (user, ms) => new Intl.DateTimeFormat("en-GB", { timeZone: user.zone || "UTC", dateStyle: "medium", timeStyle: "short" }).format(ms);
  const autoReady = Boolean(taskKey);
  const accountLine = (a) => `<strong>${esc(a.alias)}</strong> · ${esc(a.email)}${a.use_for?.length ? ` · used for ${esc(a.use_for.join(", "))}` : ""}`;
  const extras = (a) => (a.calendars || []).map(calendarChoice).filter((c) => !c.primary).map((c) => `+ ${c.name || c.id}`);
  const chips = (a) => `<div class="chips">${[...can(a).split(", "), ...extras(a)].map((c) => `<span class="chip">${esc(c)}</span>`).join("")}</div>`;
  /** The account's colour on the week page: its place among the accounts that have a calendar. */
  const colourOf = (user, a) => {
    const i = user.accounts.filter((x) => calendarMode(x) !== "off").indexOf(a);
    return i < 0 ? "" : ` style="--c:${COLOURS[i % COLOURS.length]}"`;
  };
  /** How many calendars are read for a person: Google accounts with a calendar, and calendar links. */
  const calendarCount = (user) => user.accounts.filter((a) => calendarMode(a) !== "off").length + (user.links || []).length;
  const accountRow = (user, a, extra = "") => `<div class="acct"><span class="avatar"${colourOf(user, a)}>${esc(a.alias.slice(0, 1))}</span><div class="who">${accountLine(a)}${chips(a)}</div>${extra}</div>`;

  function accountsPage(user, { back, error, report } = {}) {
    const csrf = esc(csrfFor(user));
    const full = user.accounts.length >= MAX_ACCOUNTS;
    const hours = { start: "09:00", end: "18:00", ...user.settings?.working_hours };
    const has = user.accounts.length > 0;
    const hasCalendar = calendarCount(user) > 0;
    const hidden = `<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="back" value="${esc(back || "")}">`;
    const path = back ? "" : `<div class="path">
<div${has ? ' class="done"' : ""}><i>${has ? icon("check", 14) : "1"}</i><span>Add your accounts<small>${has ? `${user.accounts.length} connected` : "Start below"}</small></span></div>
${hasCalendar ? `<a href="/calendar"><i>2</i><span>Open your week<small>All calendars as one</small></span></a>` : `<div><i>2</i><span>Open your week<small>Needs an account with a calendar</small></span></div>`}
${has ? `<a href="#claude"><i>3</i><span>Add it to Claude<small>Optional</small></span></a>` : `<div><i>3</i><span>Add it to Claude<small>Optional</small></span></div>`}</div>`;
    const claude = `<div class="card" id="claude"><div class="cardhead"><span class="badge brass">${icon("spark")}</span><h2>Add it to Claude</h2></div>
${has ? `<ol class="steps"><li>In Claude, open <strong>Settings</strong>, then <strong>Connectors</strong>, and choose <strong>Add custom connector</strong>.</li>
<li>Name it <strong>${esc(BRAND.short)}</strong> and paste this address:<span class="copy">${esc(mcpUrl.href)}</span></li>
<li>Choose <strong>Connect</strong>. Claude opens this site once so you can approve the link.</li>
<li>Start a new chat and ask: <em>What does my week look like across all my accounts?</em></li></ol>
<p class="dim small" style="margin-top:.8rem">Custom connectors need a paid Claude plan. Other assistants that support MCP connectors can use the same address.</p>` : `<p class="dim">Once you have added an account, the steps to add ${esc(BRAND.short)} to Claude appear here.</p>`}</div>`;
    const calendars = user.accounts.filter((a) => calendarMode(a) !== "off");
    const bookable = calendars.filter((a) => calendarMode(a) === "book");
    const targets = busyTargets(user.accounts);
    const busyReady = bookable.length > 0 && (calendarCount(user) > 1 || targets.length > bookable.length);
    const busyCard = `<div class="card" id="busy"><div class="cardhead"><span class="badge">${icon("lock")}</span><h2>Busy blocks</h2></div>
<p>When a meeting sits in one calendar, put a private entry called <strong>Busy</strong> at the same time in your others, so colleagues and booking tools see you as taken. Covers the next ${BUSY_DAYS} days.</p>
<p class="dim small">Share a calendar with your family or a team? Choose <strong>Calendars</strong> next to an account to show it in your week and to put busy blocks into it, so the people who share it see when you are taken.</p>
${busyReady ? `<p class="dim small">Blocks are added to: <strong>${esc(targets.map((t) => t.label).join(", "))}</strong>${calendars.length > bookable.length ? ` (the others are set to "see only")` : ""}. Only entries this service made are ever changed or removed.</p>
<form method="post" action="/busy">${hidden}<div class="actions"><button type="submit" name="do" value="sync">Update busy blocks now</button><button class="plain" type="submit" name="do" value="preview">Preview first</button><button class="plain" type="submit" name="do" value="remove">Remove all busy blocks</button></div></form>
${user.busyAt ? `<p class="dim small" style="margin-top:.8rem">Last updated ${esc(when(user, user.busyAt))}.</p>` : ""}
<hr><h3 style="font-family:var(--sans);font-size:1rem;font-weight:600;letter-spacing:0;margin:0 0 .3rem">Meeting names: ${user.settings?.busy_titles ? "on" : "off"}</h3>
${user.settings?.busy_titles ? `<p class="dim small">Each block carries the name of the meeting it stands for, not its place, guests or notes. Everyone who shares a calendar you put blocks into can read those names.</p>
<form method="post" action="/busy">${hidden}<button class="plain small" type="submit" name="do" value="names-off">Go back to "Busy"</button></form>` : `<p class="dim small">Blocks say only "Busy". Switch this on and each block carries the name of the meeting instead, so you and the people who share a calendar with you see what it is. In your own calendars the blocks stay private; in a shared calendar, such as a family one, everyone who shares it can read the names.</p>
<form method="post" action="/busy">${hidden}<button class="plain small" type="submit" name="do" value="names-on">Show meeting names</button></form>`}
<hr><h3 style="font-family:var(--sans);font-size:1rem;font-weight:600;letter-spacing:0;margin:0 0 .3rem">Automatic updates: ${user.busyAuto ? "on" : "off"}</h3>
${user.busyAuto ? `<p class="dim small">Your calendars are read about every half hour and the busy blocks brought up to date, without you pressing anything.</p>
${user.busyError ? `<p class="err small" role="alert">${icon("alert", 16)} The last automatic update, ${esc(when(user, user.busyError.at))}, did not work: ${esc(user.busyError.text)}</p>` : ""}
<form method="post" action="/busy">${hidden}<button class="plain small" type="submit" name="do" value="auto-off">Switch off automatic updates</button></form>` : `<p class="dim small">${autoReady ? "Switch this on and your calendars are read about every half hour to keep the busy blocks current as your week changes. Until then, nothing runs in the background." : "Not available on this copy of the service: update by hand after your week changes."}</p>
${autoReady ? `<form method="post" action="/busy">${hidden}<button class="plain small" type="submit" name="do" value="auto-on">Switch on automatic updates</button></form>` : ""}`}` : `<p class="dim small">${calendars.length > 1 ? `None of your accounts allows changes. Add one again with its calendar set to "See and book".` : "This needs two calendars (two accounts, or an account and a calendar link), or one account and a shared calendar chosen to receive busy blocks."}</p>`}</div>`;
    const share = user.share;
    const options = (list, chosen, label) => list.map((v) => `<option value="${v}"${v === chosen ? " selected" : ""}>${label(v)}</option>`).join("");
    const shareFields = `<div class="fields"><div class="full"><label for="share-name">Name to show <span class="hint">(optional)</span></label><input id="share-name" name="name" type="text" maxlength="60" value="${esc(share?.name || "")}" placeholder="Sam" autocomplete="off"></div>
<div><label for="share-days">How far ahead</label><select id="share-days" name="days">${options(SHARE_DAYS, share?.days || 14, (v) => `${v} days`)}</select></div>
<div><label for="share-minutes">Shortest free time to list</label><select id="share-minutes" name="minutes">${options(SHARE_MINUTES, share?.minutes || 30, (v) => `${v} minutes`)}</select></div></div>`;
    const shareCard = `<div class="card" id="share"><div class="cardhead"><span class="badge brass">${icon("arrow")}</span><h2>Share your free time</h2></div>
<p>One link that shows when you are free across every calendar, inside your working hours. It shows free time only: no meeting names, no accounts, no details.</p>
${!hasCalendar ? `<p class="dim small">This needs at least one account with a calendar.</p>` : share ? `<span class="copy">${esc(`${origin}/free/${share.token}`)}</span>
<div class="actions" style="margin-bottom:.4rem"><a class="btn small" href="/free/${esc(share.token)}">Open the page ${icon("arrow", 16)}</a></div>
<form method="post" action="/share">${hidden}${shareFields}<div class="actions" style="margin-top:1rem"><button class="plain" type="submit" name="do" value="save">Save changes</button><button class="plain" type="submit" name="do" value="new">Make a new link</button><button class="danger" type="submit" name="do" value="off">Switch off</button></div></form>
<p class="dim small" style="margin-top:.8rem">Anyone with the link can see your free time. "Make a new link" stops the old one working.</p>` : `<form method="post" action="/share">${hidden}${shareFields}<button type="submit" name="do" value="save">Create my free-time link</button></form>`}</div>`;
    const links = user.links || [];
    const linkColour = (i) => ` style="--c:${COLOURS[(calendars.length + i) % COLOURS.length]}"`;
    const linksCard = `<div class="card" id="links"><div class="cardhead"><span class="badge">${icon("calendar")}</span><h2>Calendars outside Google</h2><span class="count">${links.length} of ${MAX_LINKS}</span></div>
<p>An iCloud calendar can join your week through its link. It is shown in your week, counts as your time, and gets busy blocks in your Google calendars like any other.</p>
${links.map((l, i) => `<div class="acct"><span class="avatar"${linkColour(i)}>${esc(l.alias.slice(0, 1))}</span><div class="who"><strong>${esc(l.alias)}</strong> · iCloud calendar link<div class="chips"><span class="chip">see the calendar</span></div></div><form class="inline" method="post" action="/links/remove">${hidden}<input type="hidden" name="alias" value="${esc(l.alias)}"><button class="plain small" type="submit">Remove</button></form></div>`).join("")}
${links.length >= MAX_LINKS ? "" : `<form method="post" action="/links/add">${hidden}<div class="fields">
<div><label for="link-alias">Short name</label><input id="link-alias" name="alias" type="text" required pattern="[a-z0-9\\-]+" maxlength="30" placeholder="icloud-family" autocomplete="off"></div>
<div class="full"><label for="link-url">Calendar link</label><input id="link-url" name="link" type="text" required maxlength="500" placeholder="webcal://p01-caldav.icloud.com/published/2/..." autocomplete="off"></div></div>
<button type="submit">Add this calendar</button></form>`}
<p class="dim small" style="margin-top:.8rem">To get the link: in the Calendar app on an iPhone, tap <strong>Calendars</strong>, then the (i) next to the calendar, switch on <strong>Public Calendar</strong> and choose <strong>Share Link</strong>. Only the calendar's owner can do this. Anyone who has the link can read that calendar, so keep it to yourself: we store it encrypted and never show it again. The link is read-only, so nothing is ever written to iCloud.</p></div>`;
    const weekShare = user.weekShare;
    const weekFields = `<label for="week-name">Name to show <span class="hint">(optional)</span></label><input id="week-name" name="name" type="text" maxlength="60" value="${esc(weekShare?.name || "")}" placeholder="Sam" autocomplete="off">`;
    const weekCard = `<div class="card" id="share-week"><div class="cardhead"><span class="badge brass">${icon("calendar")}</span><h2>Share your week</h2></div>
<p>One private link to your whole week, for someone close such as your partner. It shows everything you see: every meeting with its name, time and calendar, for any week. It cannot change anything.</p>
${!hasCalendar ? `<p class="dim small">This needs at least one account with a calendar.</p>` : weekShare ? `<span class="copy">${esc(`${origin}/week/${weekShare.token}`)}</span>
<div class="actions" style="margin-bottom:.4rem"><a class="btn small" href="/week/${esc(weekShare.token)}">Open the page ${icon("arrow", 16)}</a></div>
<form method="post" action="/share-week">${hidden}${weekFields}<div class="actions" style="margin-top:1rem"><button class="plain" type="submit" name="do" value="save">Save changes</button><button class="plain" type="submit" name="do" value="new">Make a new link</button><button class="danger" type="submit" name="do" value="off">Switch off</button></div></form>` : `<form method="post" action="/share-week">${hidden}${weekFields}<button type="submit" name="do" value="save">Create my week link</button></form>`}
<p class="err small" style="margin-top:.8rem;font-weight:500">${icon("alert", 16)} Anyone who has this link can read all your meetings, work ones included. Give it only to someone you trust. "Make a new link" stops the old one working.</p></div>`;
    return page("Your accounts", `
<div class="head"><span class="eyebrow">Accounts and settings</span><h1>Your accounts</h1><p class="dim">Signed in as ${esc(user.email)}.</p></div>
${error ? `<div class="card warn"><p class="err" role="alert">${icon("alert", 18)} ${esc(error)}</p></div>` : ""}
${report ? `<div class="card tinted" role="status"><div class="cardhead"><span class="badge" style="background:#fff">${icon("check")}</span><h2>${esc(report.title)}</h2></div><ul class="ticks">${report.lines.map((l) => `<li>${icon("check", 18)}<span>${esc(l)}</span></li>`).join("")}</ul></div>` : ""}
${back ? `<div class="card tinted row"><p style="margin:0">When your accounts are as you want them, go back and finish connecting your assistant.</p><a class="btn" href="${esc(back)}">Back to connecting</a></div>` : ""}
${path}
<div class="cols"><div class="stack">
<div class="card"><div class="cardhead"><span class="badge">${icon("calendar")}</span><h2>Google accounts</h2><span class="count">${user.accounts.length} of ${MAX_ACCOUNTS}</span></div>
${user.accounts.map((a) => accountRow(user, a, `${calendarMode(a) !== "off" && !back ? `<a class="btn small plain" href="/accounts/calendars?alias=${encodeURIComponent(a.alias)}">Calendars</a>` : ""}<form class="inline" method="post" action="/accounts/remove">${hidden}<input type="hidden" name="alias" value="${esc(a.alias)}"><button class="plain small" type="submit">Remove</button></form>`)).join("") || `<div class="empty"><p>No accounts yet. Add your first one below.</p></div>`}
</div>
<div class="card"><div class="cardhead"><span class="badge">${icon("plug")}</span><h2>${full ? "Change an account" : "Add a Google account"}</h2></div>
<p class="dim small">Google will ask you to confirm exactly the access you choose here: tick every box it shows. To change what an account may do, add it again with the same short name.${full ? " You have the most accounts allowed, so a new short name will be refused." : ""}</p>
<form method="post" action="/accounts/add">${hidden}<div class="fields">
<div><label for="alias">Short name</label><input id="alias" name="alias" type="text" required pattern="[a-z0-9\\-]+" maxlength="30" placeholder="work" autocomplete="off"></div>
<div><label for="use_for">Used for <span class="hint">(optional, commas between)</span></label><input id="use_for" name="use_for" type="text" maxlength="200" placeholder="clients, invoices" autocomplete="off"></div>
<div><label for="calendar">Calendar</label><select id="calendar" name="calendar"><option value="book">See and book</option><option value="read">See only</option><option value="off">No calendar</option></select></div>
<div><label for="mail">Mail</label><select id="mail" name="mail"><option value="send">Draft and send</option><option value="draft">Draft only</option><option value="off">No mail</option></select></div>
<div class="full"><label class="tick"><input type="checkbox" name="read_mail" value="1"> Also let my assistant search and read this account's mail</label></div></div>
<button type="submit">Continue with Google ${icon("arrow", 18)}</button></form></div>
${back ? "" : linksCard}
${back ? "" : busyCard}
${back ? "" : shareCard}
${back ? "" : weekCard}
</div><div class="stack">
${!back && hasCalendar ? `<div class="card tinted"><h2>Your week is ready</h2><p class="dim">Every connected calendar together, with double bookings marked.</p><a class="btn block" href="/calendar">Open your week ${icon("arrow", 18)}</a></div>` : ""}
${back ? "" : claude}
<div class="card"><div class="cardhead"><span class="badge">${icon("clock")}</span><h2>Your time</h2></div><form method="post" action="/settings">${hidden}
<label for="zone">Time zone</label><input id="zone" name="zone" type="text" required value="${esc(user.zone || "UTC")}" placeholder="Europe/Dublin" autocomplete="off">
<div class="fields"><div><label for="start">Working day starts</label><input id="start" name="start" type="text" required pattern="[0-2]?[0-9]:[0-5][0-9]" value="${esc(hours.start)}"></div>
<div><label for="end">Working day ends</label><input id="end" name="end" type="text" required pattern="[0-2]?[0-9]:[0-5][0-9]" value="${esc(hours.end)}"></div></div>
<label class="tick"><input type="checkbox" name="weekends" value="1"${user.settings?.weekends ? " checked" : ""}> Offer free time at weekends</label>
<button class="plain" type="submit">Save</button></form></div>
<div class="card quiet"><h2>Sign out and delete</h2>
<div class="actions"><form class="inline" method="post" action="/signout"><input type="hidden" name="csrf" value="${csrf}"><button class="plain small" type="submit">Sign out here</button></form>
<form class="inline" method="post" action="/signout-everywhere"><input type="hidden" name="csrf" value="${csrf}"><button class="plain small" type="submit">Disconnect every assistant</button></form></div>
<hr><form method="post" action="/delete"><input type="hidden" name="csrf" value="${csrf}"><label class="tick" style="margin-top:0"><input type="checkbox" name="sure" value="1" required> Delete my record: every account, sign-in and setting. This cannot be undone. Busy blocks already in your calendars stay: remove them first if you want them gone.</label><button class="danger small" style="margin-top:.8rem" type="submit">Delete everything</button></form></div>
</div></div>`, { kind: "wide", active: "accounts" });
  }

  function connectPage(user, request, client) {
    const self = `/connect?request=${encodeURIComponent(request)}`;
    const manage = `/accounts?back=${encodeURIComponent(self)}`;
    return page("Connect your assistant", `
<div class="card" style="padding:2rem 1.8rem"><div style="text-align:center"><span class="badge brass" style="margin:0 auto 1rem">${icon("plug")}</span>
<h1 style="font-size:1.7rem">Let ${esc(client?.client_name || "this app")} use ${BRAND.short}?</h1><p class="dim" style="margin-top:.5rem">Signed in as ${esc(user.email)}.</p></div>
<hr><h2 style="font-size:1.05rem;font-family:var(--sans);font-weight:600;letter-spacing:0">It will be able to use</h2>
${user.accounts.map((a) => accountRow(user, a)).join("") || `<p>No Google accounts yet. Add at least one first.</p>`}
<p class="small" style="margin-top:.8rem"><a href="${esc(manage)}">${user.accounts.length ? "Add or change accounts" : "Add a Google account"}</a></p>
${user.accounts.length ? `<hr><form method="post" action="/connect/approve"><input type="hidden" name="csrf" value="${esc(csrfFor(user))}"><input type="hidden" name="request" value="${esc(request)}"><button class="block" style="margin-top:0" type="submit">Allow</button></form>
<p class="dim small" style="margin-top:.8rem;text-align:center">After you allow it you are sent back to ${esc(new URL(open("request", request).r).host)}. If you did not start this, close the page.</p>` : ""}</div>`, { kind: "center" });
  }

  /* ---------- the app ---------- */

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' https://lutenant.com; form-action 'self' https: http://localhost:* http://127.0.0.1:*" });
    next();
  });
  const html = (res, body, status = 200) => res.status(status).set("Cache-Control", "no-store").type("html").send(body);
  const form = express.urlencoded({ extended: false, limit: "8kb" });

  app.get("/health", (_req, res) => res.type("text").send("ok"));
  // The Lutenant fonts and mark, so the pages look like lutenant.com without asking another site.
  const assets = fileURLToPath(new URL("../service-assets/", import.meta.url));
  const asset = (file, type) => (_req, res) => res.set("Cache-Control", "public, max-age=2592000").type(type).sendFile(file, { root: assets }, (error) => error && !res.headersSent && res.status(404).end());
  app.get("/fonts/inter.woff2", asset("fonts/inter.woff2", "font/woff2"));
  app.get("/fonts/newsreader.woff2", asset("fonts/newsreader.woff2", "font/woff2"));
  app.get("/logo.svg", asset("logo.svg", "image/svg+xml"));
  app.get("/", (_req, res) => res.type("html").send(home(origin)));
  app.get("/privacy", (_req, res) => res.type("html").send(privacy(origin)));
  app.get("/terms", (_req, res) => res.type("html").send(terms(origin)));
  app.use(mcpAuthRouter({ provider, issuerUrl: base, resourceServerUrl: mcpUrl, resourceName: BRAND.title, clientRegistrationOptions: { clientIdGeneration: false } }));

  app.get("/signin", (req, res) => toGoogle(res, { scopes: ["openid", "email"], state: { p: "signin", next: local(req.query.next) } }));

  app.get("/google/callback", async (req, res) => {
    const state = open("gstate", req.query.state);
    if (!state || state.n !== hash(cookies(req).n)) return html(res, notice("That sign-in has expired", "Please start again.", "err"), 400);
    setCookie(res, "n", "", 0);
    if (req.query.error || !req.query.code) return html(res, notice("Sign-in was not completed", "Nothing was changed. You can try again from your accounts."), 400);
    try {
      const { token, who } = await fromGoogle(String(req.query.code));
      if (state.p === "signin") {
        const id = userId(who.sub);
        let user = await users.get(id);
        if (!user) {
          user = { id, email: who.email, created: new Date().toISOString(), tv: 1, zone: "UTC", zoneSet: false, settings: {}, accounts: [] };
          await users.put(id, user);
        }
        startSession(res, user);
        return res.redirect(302, local(state.next));
      }

      const user = await me(req);
      if (!user || user.id !== state.u) return html(res, notice("That page has expired", "Sign in and try again.", "err"), 403);
      const wanted = { ...state.a, email: who.email };
      const missing = scopesFor(wanted).filter((s) => s.startsWith("https://") && !String(token.scope || "").split(" ").includes(s));
      if (missing.length || !token.refresh_token) {
        await revoke(token.refresh_token || token.access_token);
        throw new HubError("Google did not grant everything this account needs. Add it again and tick every box on Google's screen.");
      }
      const others = user.accounts.filter((a) => a.alias !== wanted.alias);
      if (others.some((a) => a.email.toLowerCase() === who.email.toLowerCase())) {
        await revoke(token.refresh_token);
        throw new HubError(`${who.email} is already added under another short name. Remove that one first, or reuse its short name.`);
      }
      const replaced = user.accounts.find((a) => a.alias === wanted.alias);
      // Adding the same Google account again keeps its calendar choices.
      const same = replaced && replaced.email.toLowerCase() === who.email.toLowerCase() && calendarMode(wanted) !== "off";
      if (same && replaced.calendars) wanted.calendars = replaced.calendars;
      if (same && replaced.busy_calendars?.length && calendarMode(wanted) === "book") wanted.busy_calendars = replaced.busy_calendars;
      const accounts = [...others, { ...wanted, refresh_token: token.refresh_token }];
      checkConfig({ accounts: accounts.map(({ refresh_token: _kept, ...a }) => a), settings: user.settings });
      if (!user.zoneSet && calendarMode(wanted) !== "off") {
        const primary = await (await fetch(GOOGLE_PRIMARY, { headers: { authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(10_000) })).json().catch(() => ({}));
        if (validZone(primary.timeZone)) Object.assign(user, { zone: primary.timeZone, zoneSet: true });
      }
      await users.put(user.id, { ...user, accounts });
      if (replaced && replaced.refresh_token !== token.refresh_token) await revoke(replaced.refresh_token);
      return res.redirect(302, state.back ? `/accounts?back=${encodeURIComponent(local(state.back))}` : "/accounts");
    } catch (error) {
      if (!(error instanceof HubError)) throw error;
      const user = await me(req);
      return html(res, user ? accountsPage(user, { error: error.message, back: state.back && local(state.back) }) : notice("Sign-in was not completed", error.message, "err"), 400);
    }
  });

  app.get("/accounts", async (req, res) => {
    const user = await me(req);
    if (!user) return res.redirect(302, `/signin?next=${encodeURIComponent(local(req.originalUrl))}`);
    const back = typeof req.query.back === "string" && req.query.back.startsWith("/connect?") ? req.query.back : "";
    html(res, accountsPage(user, { back }));
  });

  // Every connected calendar as one week, for the signed-in person only. Read-only.
  app.get("/calendar", async (req, res) => {
    const user = await me(req);
    if (!user) return res.redirect(302, `/signin?next=${encodeURIComponent(local(req.originalUrl))}`);
    if (!calendarCount(user)) return res.redirect(302, "/accounts");
    try {
      const body = await withTenant(tenantFor(user), async () => {
        const config = loadConfig();
        const week = weekOf(typeof req.query.week === "string" ? req.query.week : "", user.zone || "UTC");
        const all = await readAll(sources(config), week.from, week.to, config.settings.ignore_markers);
        return calendarPage(calendarData(all, { from: week.from, to: week.to, zone: user.zone || "UTC", settings: config.settings }), week, { email: user.email });
      });
      html(res, body);
    } catch (error) {
      console.error(error.message);
      html(res, notice("Your week could not be shown", error instanceof HubError ? error.message : "Something went wrong reading your calendars. Try again in a moment.", "err"), 502);
    }
  });

  const backTo = (req) => (typeof req.body.back === "string" && req.body.back.startsWith("/connect?") ? req.body.back : "");
  const again = (req) => (backTo(req) ? `/accounts?back=${encodeURIComponent(backTo(req))}` : "/accounts");

  app.post("/accounts/add", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    const account = {
      alias: String(req.body.alias || "").trim().toLowerCase(),
      use_for: String(req.body.use_for || "").split(",").map((s) => s.trim().slice(0, 40)).filter(Boolean).slice(0, 8),
      mail: ["send", "draft", "off"].includes(req.body.mail) ? req.body.mail : "send",
      read_mail: req.body.read_mail === "1" && req.body.mail !== "off",
      calendar: ["book", "read", "off"].includes(req.body.calendar) ? req.body.calendar : "read",
    };
    try {
      if (account.mail === "off" && account.calendar === "off") throw new HubError("Switch on mail or the calendar, or there is nothing for this account to do.");
      const others = user.accounts.filter((a) => a.alias !== account.alias).map(({ refresh_token: _kept, ...a }) => a);
      checkConfig({ accounts: [...others, account], settings: user.settings });
    } catch (error) {
      if (!(error instanceof HubError)) throw error;
      return html(res, accountsPage(user, { error: error.message.replace("config.json lists", "That would make").replace("config.json", "your settings"), back: backTo(req) }), 400);
    }
    toGoogle(res, { scopes: scopesFor(account), offline: true, state: { p: "add", u: user.id, a: account, back: backTo(req) } });
  });

  app.post("/accounts/remove", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    const gone = user.accounts.find((a) => a.alias === req.body.alias);
    if (gone) {
      await users.put(user.id, { ...user, accounts: user.accounts.filter((a) => a !== gone) });
      await revoke(gone.refresh_token);
    }
    res.redirect(303, again(req));
  });

  app.post("/settings", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    const settings = { ...user.settings, working_hours: { start: String(req.body.start || ""), end: String(req.body.end || "") }, weekends: req.body.weekends === "1" };
    const zone = String(req.body.zone || "").trim();
    try {
      if (!validZone(zone)) throw new HubError(`"${zone}" is not a time zone. Use a name such as Europe/Dublin or America/New_York.`);
      checkConfig({ accounts: [], settings });
    } catch (error) {
      if (!(error instanceof HubError)) throw error;
      return html(res, accountsPage(user, { error: error.message.replace("settings.working_hours.", "Working day "), back: backTo(req) }), 400);
    }
    await users.put(user.id, { ...user, settings, zone, zoneSet: true });
    res.redirect(303, again(req));
  });

  /* ---------- calendars outside Google, read through their link ---------- */
  app.post("/links/add", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    const alias = String(req.body.alias || "").trim().toLowerCase();
    const others = (user.links || []).filter((l) => l.alias !== alias);
    try {
      const link = { alias, link: linkUrl(String(req.body.link || "").slice(0, 500), { hosted: true }) };
      checkConfig({ accounts: user.accounts.map(({ refresh_token: _kept, ...a }) => a), links: [...others, link], settings: user.settings });
      // Read it once before saving, so a link that does not work is refused now, not found out later.
      await withTenant(tenantFor(user), () => linkEvents(link, Date.now(), Date.now() + 7 * 86_400_000));
      await users.put(user.id, { ...user, links: [...others, link] });
    } catch (error) {
      if (!(error instanceof HubError)) throw error;
      return html(res, accountsPage(user, { error: error.message }), 400);
    }
    if (user.share) freeCache.delete(user.share.token);
    res.redirect(303, "/accounts#links");
  });

  app.post("/links/remove", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    await users.put(user.id, { ...user, links: (user.links || []).filter((l) => l.alias !== req.body.alias) });
    if (user.share) freeCache.delete(user.share.token);
    res.redirect(303, "/accounts#links");
  });

  /* ---------- which calendars of an account count: its own, a family calendar, a team's ---------- */
  function calendarsPage(user, account, list, { error } = {}) {
    const chosen = Array.isArray(account.calendars) ? new Set(account.calendars.map((c) => calendarChoice(c).id)) : null;
    const shows = (c) => c.primary || (chosen ? chosen.has(c.id) : c.own);
    const busy = new Set((account.busy_calendars || []).map((c) => calendarChoice(c).id));
    const book = calendarMode(account) === "book";
    const kind = (c) => (c.primary ? "Your main calendar" : c.own ? "Yours" : c.writable ? "Shared with you, you can add to it" : "Shared with you, read only");
    const rows = [...list].sort((x, y) => Number(y.primary) - Number(x.primary) || Number(y.own) - Number(x.own) || x.name.localeCompare(y.name)).map((c, i) => `<div class="acct" style="align-items:flex-start"><div class="who"><strong>${esc(c.name)}</strong><div class="dim small">${kind(c)}</div>
<label class="tick" for="show-${i}" style="margin-top:.5rem"><input id="show-${i}" type="checkbox" name="show" value="${esc(c.id)}"${shows(c) ? " checked" : ""}${c.primary ? " disabled" : ""}> Show in my week and count as my time</label>
${c.primary ? "" : book && c.writable ? `<label class="tick" for="busy-${i}" style="margin-top:.3rem"><input id="busy-${i}" type="checkbox" name="busy" value="${esc(c.id)}"${busy.has(c.id) ? " checked" : ""}> Put my busy blocks here, so the people who share it see when I am taken</label>` : ""}</div></div>`).join("");
    return page(`Calendars of ${account.alias}`, `
<div class="head"><span class="eyebrow">Accounts and settings</span><h1>Calendars of ${esc(account.alias)}</h1><p class="dim">${esc(account.email)}</p></div>
${error ? `<div class="card warn"><p class="err" role="alert">${icon("alert", 18)} ${esc(error)}</p></div>` : ""}
<div class="card"><div class="cardhead"><span class="badge">${icon("calendar")}</span><h2>Choose what counts</h2></div>
<p class="dim small">A calendar you show appears in your week, counts when checking for double bookings and free time, and is copied as busy blocks to your other accounts. Use it for a family calendar that someone else also books.</p>
<form method="post" action="/accounts/calendars"><input type="hidden" name="csrf" value="${esc(csrfFor(user))}"><input type="hidden" name="alias" value="${esc(account.alias)}">
${rows}
${book ? `<hr><label for="busy_name">Your name on busy blocks in shared calendars <span class="hint">(optional)</span></label><input id="busy_name" name="busy_name" type="text" maxlength="40" value="${esc(user.settings?.busy_name || "")}" placeholder="Sam" autocomplete="off">
<p class="dim small" style="margin-top:.4rem">With a name, the blocks read "Sam busy". Without one they read "Busy". Everyone who shares the calendar sees them, with the time only, unless you switch on meeting names under Busy blocks on your accounts. After saving, choose "Update busy blocks now" on your accounts.</p>` : `<p class="dim small" style="margin-top:.8rem">To put busy blocks into a shared calendar, add this account again with its calendar set to "See and book".</p>`}
<div class="actions" style="margin-top:1rem"><button type="submit">Save</button><a class="btn plain" href="/accounts">Cancel</a></div></form></div>
<p class="dim small">A calendar you add in Google later does not count until you tick it here.</p>`, { kind: "center", active: "accounts" });
  }

  const listFor = (user, account) => withTenant(tenantFor(user), () => listCalendars(loadConfig().accounts.find((a) => a.alias === account.alias)));
  const unlisted = (error) => notice("The calendars could not be listed", error instanceof HubError ? error.message : "Something went wrong asking Google. Try again in a moment.", "err");

  app.get("/accounts/calendars", async (req, res) => {
    const user = await me(req);
    if (!user) return res.redirect(302, `/signin?next=${encodeURIComponent(local(req.originalUrl))}`);
    const account = user.accounts.find((a) => a.alias === req.query.alias && calendarMode(a) !== "off");
    if (!account) return res.redirect(302, "/accounts");
    try {
      html(res, calendarsPage(user, account, await listFor(user, account)));
    } catch (error) {
      console.error(error.message);
      html(res, unlisted(error), 502);
    }
  });

  app.post("/accounts/calendars", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    const account = user.accounts.find((a) => a.alias === req.body.alias && calendarMode(a) !== "off");
    if (!account) return res.redirect(303, "/accounts");
    let list;
    try {
      list = await listFor(user, account); // names and rights come from Google, never from the form
    } catch (error) {
      console.error(error.message);
      return html(res, unlisted(error), 502);
    }
    const ticked = (name) => new Set([req.body[name]].flat().filter((v) => typeof v === "string"));
    const [show, busy] = [ticked("show"), ticked("busy")];
    const keep = ({ id, name, primary }) => ({ id, name: name.slice(0, 80), ...(primary ? { primary: true } : {}) });
    const calendars = list.filter((c) => c.primary || show.has(c.id)).map(keep);
    const busyCalendars = calendarMode(account) === "book" ? list.filter((c) => !c.primary && c.writable && busy.has(c.id)).map(keep) : [];
    // A shared calendar that stops receiving busy blocks is cleared of them first.
    const dropped = (account.busy_calendars || []).map((c) => calendarChoice(c).id).filter((id) => !busyCalendars.some((c) => c.id === id));
    try {
      await withTenant(tenantFor(user), async () => {
        const mine = loadConfig().accounts.find((a) => a.alias === account.alias);
        for (const id of dropped) await removeCopiesFrom(mine, id);
      });
    } catch (error) {
      console.error(error.message);
      return html(res, calendarsPage(user, account, list, { error: "The busy blocks in a calendar you unticked could not be removed, so nothing was saved. Try again in a moment." }), 502);
    }
    const { busy_calendars: _old, ...rest } = account;
    const next = { ...rest, calendars, ...(busyCalendars.length ? { busy_calendars: busyCalendars } : {}) };
    const settings = { ...user.settings, ...(calendarMode(account) === "book" ? { busy_name: String(req.body.busy_name || "").trim().slice(0, 40) } : {}) };
    await users.put(user.id, { ...user, settings, accounts: user.accounts.map((a) => (a === account ? next : a)) });
    if (user.share) freeCache.delete(user.share.token);
    res.redirect(303, "/accounts");
  });

  /* ---------- busy blocks: a private "Busy" entry in the other calendars ---------- */
  const busyRunning = new Set(); // people whose blocks are being updated right now
  app.post("/busy", form, async (req, res) => {
    let user = await poster(req, res);
    if (!user) return;
    const act = ["sync", "preview", "remove", "auto-on", "auto-off", "names-on", "names-off"].includes(req.body.do) ? req.body.do : "preview";
    if (act === "auto-off") {
      const { busyError: _gone, ...rest } = user;
      await users.put(user.id, { ...rest, busyAuto: false });
      await autoList((ids) => ids.filter((id) => id !== user.id));
      return res.redirect(303, "/accounts#busy");
    }
    if (act === "auto-on" && !autoReady) return res.redirect(303, "/accounts#busy");
    // One update at a time for a person: two at once would each add the same blocks.
    if (act !== "preview" && busyRunning.has(user.id)) {
      return html(res, accountsPage(user, { error: "An update of your busy blocks is already running. Give it a minute, then look again." }), 409);
    }
    const targets = busyTargets(user.accounts);
    if (!targets.length || (calendarCount(user) < 2 && targets.length < 2)) {
      return html(res, accountsPage(user, { error: "Busy blocks need two calendars, and at least one Google account set to \"See and book\"." }), 400);
    }
    if (act !== "preview") busyRunning.add(user.id);
    try {
      if (act === "names-on" || act === "names-off") {
        // Saved first, then the blocks are rewritten below so the calendars match the choice.
        user = { ...user, settings: { ...user.settings, busy_titles: act === "names-on" } };
        await users.put(user.id, user);
      }
      const lines = await withTenant(tenantFor(user), async () => {
        const config = loadConfig();
        return syncBusyCopies({ ...config, settings: { ...config.settings, busy_copy_days: BUSY_DAYS } }, { dryRun: act === "preview", remove: act === "remove" });
      });
      let fresh = user;
      if (act !== "preview") {
        // Removing everything also stops automatic updates, or the blocks would come straight back.
        const { busyError: _gone, ...latest } = (await users.get(user.id)) || user;
        fresh = { ...latest, busyAt: act === "remove" ? undefined : Date.now(), busyAuto: act === "auto-on" ? true : act === "remove" ? false : latest.busyAuto };
        await users.put(user.id, fresh);
        if (act === "auto-on") await autoList((ids) => [...ids.filter((id) => id !== user.id), user.id]);
        if (act === "remove") await autoList((ids) => ids.filter((id) => id !== user.id));
      }
      const title = act === "preview" ? "Preview: nothing was changed" : act === "remove" ? "Busy blocks removed" : act === "auto-on" ? "Automatic updates are on, and your busy blocks are up to date" : act === "names-on" ? "Your busy blocks now carry meeting names" : act === "names-off" ? "Your busy blocks say only \"Busy\" again" : "Busy blocks updated";
      html(res, accountsPage(fresh, { report: { title, lines: lines.map((l) => l.replace(/busy copies/g, "busy blocks")) } }));
    } catch (error) {
      if (!(error instanceof HubError)) console.error(error.message);
      html(res, accountsPage(user, { error: error instanceof HubError ? error.message : "Busy blocks could not be updated. Some may have been changed: use Preview to see what is left to do." }), error instanceof HubError ? 400 : 502);
    } finally {
      if (act !== "preview") busyRunning.delete(user.id);
    }
  });

  /* ---------- automatic busy blocks: a scheduler calls this; it acts only for people who switched it on ---------- */
  async function autoList(change) {
    const ids = (await users.get(AUTO_LIST))?.ids || [];
    if (!change) return ids;
    const next = change(ids);
    await users.put(AUTO_LIST, { ids: next });
    return next;
  }

  const sameKey = (given) => {
    const [a, b] = [hash(given), hash(taskKey)].map((v) => Buffer.from(v));
    return Boolean(taskKey) && typeof given === "string" && timingSafeEqual(a, b);
  };

  app.post("/tasks/busy", async (req, res) => {
    if (!sameKey(req.get("x-task-key"))) return res.status(404).end();
    const started = Date.now();
    const ids = await autoList();
    const tally = { people: ids.length, updated: 0, failed: 0, skipped: 0, left: 0 };
    const keep = [];
    for (const [i, id] of ids.entries()) {
      if (Date.now() - started > AUTO_BUDGET) {
        tally.left = ids.length - i;
        keep.unshift(...ids.slice(i)); // those not reached go first next time
        break;
      }
      const user = await users.get(id);
      if (!user?.busyAuto) continue; // gone or switched off: drop from the list
      keep.push(id);
      const targets = busyTargets(user.accounts);
      if (!targets.length || (calendarCount(user) < 2 && targets.length < 2)) {
        tally.skipped += 1;
        continue;
      }
      if (busyRunning.has(id)) {
        tally.skipped += 1;
        continue;
      }
      busyRunning.add(id);
      let failure = null;
      try {
        await withTenant(tenantFor(user), async () => {
          const config = loadConfig();
          await syncBusyCopies({ ...config, settings: { ...config.settings, busy_copy_days: BUSY_DAYS } });
        });
      } catch (error) {
        console.error(`automatic busy blocks: ${error instanceof HubError ? "a calendar could not be read or changed" : error.message}`);
        failure = { at: Date.now(), text: error instanceof HubError ? error.message : "Something went wrong at Google. It will be tried again." };
      } finally {
        busyRunning.delete(id);
      }
      // Save onto the newest record, so a change made meanwhile is not lost.
      const latest = await users.get(id);
      if (latest?.busyAuto) {
        const { busyError: _old, ...rest } = latest;
        await users.put(id, failure ? { ...rest, busyError: failure } : { ...rest, busyAt: Date.now() });
      }
      tally[failure ? "failed" : "updated"] += 1;
    }
    // Keep anyone who switched it on while this ran.
    await autoList((now) => [...keep, ...now.filter((id) => !ids.includes(id))]);
    res.json(tally);
  });

  /* ---------- the free-time link ---------- */
  const shareId = (token) => `share-${createHash("sha256").update(`share:${token}`).digest("hex").slice(0, 40)}`;
  const freeCache = new Map(); // token -> { at, body }

  app.post("/share", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    const act = ["save", "new", "off"].includes(req.body.do) ? req.body.do : "save";
    const old = user.share;
    if (old) freeCache.delete(old.token);
    if (act === "off") {
      if (old) await users.delete(shareId(old.token));
      const { share: _gone, ...rest } = user;
      await users.put(user.id, rest);
      return res.redirect(303, "/accounts#share");
    }
    let token = old?.token;
    if (!token || act === "new") {
      if (old) await users.delete(shareId(old.token));
      token = randomBytes(15).toString("base64url");
      await users.put(shareId(token), { pointer: true, u: user.id });
    }
    await users.put(user.id, { ...user, share: { token, ...shareChoices(req.body) } });
    res.redirect(303, "/accounts#share");
  });

  /* ---------- the week link: the whole week, read-only, for whoever holds it ---------- */
  const weekId = (token) => `share-${createHash("sha256").update(`week:${token}`).digest("hex").slice(0, 40)}`;
  const weekCache = new Map(); // token and week -> { at, body }
  const forgetWeek = (token) => { for (const key of weekCache.keys()) if (key.startsWith(`${token}|`)) weekCache.delete(key); };

  app.post("/share-week", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    const act = ["save", "new", "off"].includes(req.body.do) ? req.body.do : "save";
    const old = user.weekShare;
    if (old) forgetWeek(old.token);
    if (act === "off") {
      if (old) await users.delete(weekId(old.token));
      const { weekShare: _gone, ...rest } = user;
      await users.put(user.id, rest);
      return res.redirect(303, "/accounts#share-week");
    }
    let token = old?.token;
    if (!token || act === "new") {
      if (old) await users.delete(weekId(old.token));
      token = randomBytes(15).toString("base64url");
      await users.put(weekId(token), { pointer: true, u: user.id });
    }
    await users.put(user.id, { ...user, weekShare: { token, name: String(req.body.name || "").trim().slice(0, 60) } });
    res.redirect(303, "/accounts#share-week");
  });

  app.get("/week/:token", async (req, res) => {
    const token = String(req.params.token || "");
    res.set("X-Robots-Tag", "noindex, nofollow");
    const gone = () => html(res, notice("This link is not in use", "The person who shared it has switched it off or made a new one. Ask them for the current link."), 404);
    if (!/^[A-Za-z0-9_-]{20}$/.test(token)) return gone();
    const pointer = await users.get(weekId(token));
    const user = pointer?.pointer && (await users.get(pointer.u));
    if (!user?.weekShare || user.weekShare.token !== token) return gone();
    const zone = user.zone || "UTC";
    const week = weekOf(typeof req.query.week === "string" ? req.query.week : "", zone);
    const key = `${token}|${week.date}`;
    const cached = weekCache.get(key);
    if (cached && Date.now() - cached.at < 60_000) return html(res, cached.body);
    try {
      const body = await withTenant(tenantFor(user), async () => {
        const config = loadConfig();
        const all = await readAll(sources(config), week.from, week.to, config.settings.ignore_markers);
        return calendarPage(calendarData(all, { from: week.from, to: week.to, zone, settings: config.settings }), week, { shared: { path: `/week/${token}`, name: user.weekShare.name } });
      });
      if (weekCache.size > 500) weekCache.clear();
      weekCache.set(key, { at: Date.now(), body });
      html(res, body);
    } catch (error) {
      console.error(error.message);
      html(res, notice("This week could not be shown", "Something went wrong reading the calendars. Try again in a moment.", "err"), 502);
    }
  });

  // Public: free time only, for whoever holds the link. Never titles, accounts or addresses.
  app.get("/free/:token", async (req, res) => {
    const token = String(req.params.token || "");
    res.set("X-Robots-Tag", "noindex, nofollow");
    const gone = () => html(res, notice("This link is not in use", "The person who shared it has switched it off or made a new one. Ask them for the current link."), 404);
    if (!/^[A-Za-z0-9_-]{20}$/.test(token)) return gone();
    const cached = freeCache.get(token);
    if (cached && Date.now() - cached.at < FREE_CACHE) return html(res, cached.body);
    const pointer = await users.get(shareId(token));
    const user = pointer?.pointer && (await users.get(pointer.u));
    if (!user?.share || user.share.token !== token) return gone();
    const { name, days, minutes } = user.share;
    const zone = user.zone || "UTC";
    let view = null;
    try {
      view = await withTenant(tenantFor(user), async () => {
        const config = loadConfig();
        const w = Date.now();
        const all = await readAll(sources(config), w, w + (days + 1) * 86_400_000, config.settings.ignore_markers);
        return all.unread.length ? null : freeDays(all.events, { now: w, days, minutes, zone, settings: config.settings });
      });
    } catch (error) {
      console.error(error.message);
    }
    const body = freePage(view, { name, zone, minutes, days });
    if (freeCache.size > 500) freeCache.clear();
    if (view) freeCache.set(token, { at: Date.now(), body });
    html(res, body, view ? 200 : 503);
  });

  app.post("/signout", form, async (req, res) => {
    if (!(await poster(req, res))) return;
    setCookie(res, "s", "", 0);
    res.redirect(303, "/");
  });

  app.post("/signout-everywhere", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    const next = { ...user, tv: user.tv + 1 };
    await users.put(user.id, next);
    startSession(res, next); // this browser stays signed in; every assistant must connect again
    res.redirect(303, "/accounts");
  });

  app.post("/delete", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    if (req.body.sure !== "1") return res.redirect(303, "/accounts");
    if (user.share) {
      freeCache.delete(user.share.token);
      await users.delete(shareId(user.share.token));
    }
    if (user.weekShare) {
      forgetWeek(user.weekShare.token);
      await users.delete(weekId(user.weekShare.token));
    }
    await users.delete(user.id);
    if (user.busyAuto) await autoList((ids) => ids.filter((id) => id !== user.id));
    await Promise.all(user.accounts.map((a) => revoke(a.refresh_token)));
    setCookie(res, "s", "", 0);
    html(res, page("Deleted", `<div class="card" style="text-align:center;padding:2.2rem 1.8rem"><span class="badge" style="margin:0 auto 1rem">${icon("check")}</span><h1 style="font-size:1.7rem;margin-bottom:.6rem">Your record is deleted</h1><p>Every account, sign-in and setting has been erased, and our access at Google has been withdrawn. Assistants you had connected can no longer use the service.</p></div>`, { kind: "center" }));
  });

  app.get("/connect", async (req, res) => {
    const request = typeof req.query.request === "string" ? req.query.request : "";
    const data = open("request", request);
    if (!data) return html(res, notice("This request has expired", "Go back to your assistant and connect again.", "err"), 400);
    const user = await me(req);
    if (!user) return res.redirect(302, `/signin?next=${encodeURIComponent(`/connect?request=${encodeURIComponent(request)}`)}`);
    html(res, connectPage(user, request, provider.clientsStore.getClient(data.c)));
  });

  app.post("/connect/approve", form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    const data = open("request", req.body.request);
    if (!data || !user.accounts.length) return html(res, notice("This request has expired", "Go back to your assistant and connect again.", "err"), 400);
    const back = new URL(data.r);
    back.searchParams.set("code", seal("code", { c: data.c, r: data.r, ch: data.ch, u: user.id, tv: user.tv, id: randomUUID() }, CODE_TTL));
    if (data.s) back.searchParams.set("state", data.s);
    res.set("Cache-Control", "no-store").redirect(302, back.href);
  });

  /* ---------- the connector ---------- */

  const resourceMetadata = getOAuthProtectedResourceMetadataUrl(mcpUrl);
  const bearer = requireBearerAuth({ verifier: provider, resourceMetadataUrl: resourceMetadata });
  const calls = new Map(); // person -> { minute, count }

  app.post("/mcp", bearer, express.json({ limit: "1mb" }), async (req, res) => {
    const user = await holder(req.auth.extra);
    if (!user) {
      return res.status(401).set("WWW-Authenticate", `Bearer error="invalid_token", error_description="Connect again", resource_metadata="${resourceMetadata}"`).json({ error: "invalid_token", error_description: "Connect again." });
    }
    const minute = Math.floor(now() / 60);
    const seen = calls.get(user.id);
    const count = seen?.minute === minute ? seen.count + 1 : 1;
    if (calls.size > 10_000) calls.clear();
    calls.set(user.id, { minute, count });
    if (count > CALLS_PER_MINUTE) return res.status(429).set("Retry-After", "60").json({ jsonrpc: "2.0", error: { code: -32000, message: "Too many requests. Try again in a minute." }, id: null });

    await withTenant(tenantFor(user), async () => {
      try {
        const server = createServer(); // one fresh server per request, for this person only
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on("close", () => {
          transport.close();
          server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
      } catch (error) {
        console.error(error.message);
        if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
      }
    });
  });
  app.all("/mcp", bearer, (_req, res) => res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }));

  app.use((error, _req, res, _next) => {
    console.error(error?.message || error);
    if (!res.headersSent) html(res, notice("Something went wrong", "Nothing was changed. Please try again in a moment.", "err"), 500);
  });
  return app;
}

export function startService() {
  const env = process.env;
  if (!env.ONE_CALENDAR_URL) throw new Error("ONE_CALENDAR_URL must be the public address of the service, e.g. https://calendar.example.com");
  const backend = env.ONE_CALENDAR_STORE === "memory" ? memoryBackend() : firestoreBackend({ project: env.ONE_CALENDAR_PROJECT });
  if (env.ONE_CALENDAR_STORE !== "memory" && !env.ONE_CALENDAR_PROJECT) throw new Error("ONE_CALENDAR_PROJECT must name the Google Cloud project that holds the database.");
  const port = Number(env.PORT) || 8080;
  if (env.ONE_CALENDAR_TASK_KEY && env.ONE_CALENDAR_TASK_KEY.length < 32) throw new Error("ONE_CALENDAR_TASK_KEY must be at least 32 random characters.");
  // ONE_CALENDAR_TASK_KEY is optional: with it, a scheduler may POST /tasks/busy (header x-task-key) to keep busy blocks current.
  serviceApp({ url: env.ONE_CALENDAR_URL, secret: env.ONE_CALENDAR_SECRET, google: { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET }, backend, taskKey: env.ONE_CALENDAR_TASK_KEY })
    .listen(port, () => console.error(`one-calendar service on port ${port} for ${env.ONE_CALENDAR_URL}`));
}
