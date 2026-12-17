// The shared service: the same tools, for anyone, each person on their own Google accounts.
//
// A person signs in with Google (that only says who they are), adds up to five Google
// accounts on the accounts page, choosing what each may do, and connects an assistant, which
// gets a token tied to that person. Every request then runs with that person's record and
// nobody else's. Records are stored encrypted; clients, codes and tokens are signed values.
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { InvalidGrantError, InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import { calendarData, readAll } from "./calendar.mjs";
import { HubError, MAX_ACCOUNTS, calendarMode, checkConfig, loadConfig, mailMode, readsMail } from "./config.mjs";
import { TOKEN_URL, scopesFor } from "./google.mjs";
import { signer } from "./hosted.mjs";
import { createServer } from "./server.mjs";
import { calendarPage, weekOf } from "./service-calendar.mjs";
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
export function serviceApp({ url, secret, google, backend }) {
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
    config: { accounts: user.accounts.map(({ refresh_token: _kept, ...account }) => account), settings: user.settings || {} },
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

  const accountLine = (a) => `<strong>${esc(a.alias)}</strong> · ${esc(a.email)}${a.use_for?.length ? ` · used for ${esc(a.use_for.join(", "))}` : ""}`;
  const chips = (a) => `<div class="chips">${can(a).split(", ").map((c) => `<span class="chip">${esc(c)}</span>`).join("")}</div>`;
  /** The account's colour on the week page: its place among the accounts that have a calendar. */
  const colourOf = (user, a) => {
    const i = user.accounts.filter((x) => calendarMode(x) !== "off").indexOf(a);
    return i < 0 ? "" : ` style="--c:${COLOURS[i % COLOURS.length]}"`;
  };
  const accountRow = (user, a, extra = "") => `<div class="acct"><span class="avatar"${colourOf(user, a)}>${esc(a.alias.slice(0, 1))}</span><div class="who">${accountLine(a)}${chips(a)}</div>${extra}</div>`;

  function accountsPage(user, { back, error } = {}) {
    const csrf = esc(csrfFor(user));
    const full = user.accounts.length >= MAX_ACCOUNTS;
    const hours = { start: "09:00", end: "18:00", ...user.settings?.working_hours };
    const has = user.accounts.length > 0;
    const hasCalendar = user.accounts.some((a) => calendarMode(a) !== "off");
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
    return page("Your accounts", `
<div class="head"><span class="eyebrow">Accounts and settings</span><h1>Your accounts</h1><p class="dim">Signed in as ${esc(user.email)}.</p></div>
${error ? `<div class="card warn"><p class="err" role="alert">${icon("alert", 18)} ${esc(error)}</p></div>` : ""}
${back ? `<div class="card tinted row"><p style="margin:0">When your accounts are as you want them, go back and finish connecting your assistant.</p><a class="btn" href="${esc(back)}">Back to connecting</a></div>` : ""}
${path}
<div class="cols"><div class="stack">
<div class="card"><div class="cardhead"><span class="badge">${icon("calendar")}</span><h2>Google accounts</h2><span class="count">${user.accounts.length} of ${MAX_ACCOUNTS}</span></div>
${user.accounts.map((a) => accountRow(user, a, `<form class="inline" method="post" action="/accounts/remove">${hidden}<input type="hidden" name="alias" value="${esc(a.alias)}"><button class="plain small" type="submit">Remove</button></form>`)).join("") || `<div class="empty"><p>No accounts yet. Add your first one below.</p></div>`}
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
<hr><form method="post" action="/delete"><input type="hidden" name="csrf" value="${csrf}"><label class="tick" style="margin-top:0"><input type="checkbox" name="sure" value="1" required> Delete my record: every account, sign-in and setting. This cannot be undone.</label><button class="danger small" style="margin-top:.8rem" type="submit">Delete everything</button></form></div>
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
    if (!user.accounts.some((a) => calendarMode(a) !== "off")) return res.redirect(302, "/accounts");
    try {
      const body = await withTenant(tenantFor(user), async () => {
        const config = loadConfig();
        const week = weekOf(typeof req.query.week === "string" ? req.query.week : "", user.zone || "UTC");
        const all = await readAll(config.accounts, week.from, week.to, config.settings.ignore_markers);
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
    await users.delete(user.id);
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
  serviceApp({ url: env.ONE_CALENDAR_URL, secret: env.ONE_CALENDAR_SECRET, google: { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET }, backend })
    .listen(port, () => console.error(`one-calendar service on port ${port} for ${env.ONE_CALENDAR_URL}`));
}
