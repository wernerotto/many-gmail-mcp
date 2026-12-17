// Hosted mode: the same tools over HTTPS, for assistants that cannot start a local program.
//
// The server holds sign-ins that can send mail, so nothing is served without a token, and a
// token is only issued to someone who types the owner's access key. It keeps no state: client
// ids, codes and tokens are signed values, so it can scale to zero and restart freely.
// Changing the access key ends every session.
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { InvalidGrantError, InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import { bundle, loadConfig } from "./config.mjs";
import { createServer } from "./server.mjs";

const MINUTE = 60;
const DAY = 86_400;
const ACCESS_TTL = 60 * MINUTE;
const REFRESH_TTL = 60 * DAY;
const CODE_TTL = 5 * MINUTE;
const REQUEST_TTL = 10 * MINUTE;
const CLIENT_TTL = 3650 * DAY;
const MAX_WRONG_KEYS = 10; // per address, per 15 minutes

const now = () => Math.floor(Date.now() / 1000);
const digest = (text) => createHash("sha256").update(String(text)).digest();
export const sameSecret = (a, b) => timingSafeEqual(digest(a), digest(b));

/** Signed, expiring values. `kind` stops one sort of value being used as another. */
export function signer(secret) {
  const key = digest(`many-gmail signing key\n${secret}`);
  const mac = (text) => createHmac("sha256", key).update(text).digest("base64url");
  return {
    seal(kind, data, ttl) {
      const body = Buffer.from(JSON.stringify({ ...data, k: kind, exp: now() + ttl })).toString("base64url");
      return `${body}.${mac(body)}`;
    },
    open(kind, value) {
      const [body, sig, extra] = String(value ?? "").split(".");
      if (!body || !sig || extra !== undefined || !sameSecret(sig, mac(body))) return null;
      try {
        const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
        return data.k === kind && data.exp > now() ? data : null;
      } catch {
        return null;
      }
    },
  };
}

const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title, body) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:26rem;margin:12vh auto;padding:0 1.25rem;color:#1a1a1a}
input,button{font:inherit;width:100%;box-sizing:border-box;padding:.6rem .7rem;margin-top:.5rem;border-radius:.4rem;border:1px solid #888}
button{background:#1a1a1a;color:#fff;border-color:#1a1a1a;cursor:pointer}.err{color:#b00020}.dim{color:#555;font-size:.9rem;overflow-wrap:anywhere}</style>
<p class="dim" style="margin:0 0 1.5rem"><img src="https://lutenant.com/assets/icon-512.png" alt="" width="28" height="28" style="vertical-align:middle;border-radius:6px;margin-right:.5rem">Many Gmail by Lutenant</p>
<h1 style="font-size:1.25rem">${esc(title)}</h1>${body}`;
}

function keyForm(request, { client, to, error }) {
  return page("Allow access to your Google accounts?", `
<p><strong>${esc(client || "An app")}</strong> is asking to use many-gmail: send mail and read calendars on the accounts set up here.</p>
<p class="dim">After approval you are sent back to ${esc(to)}. If you did not start this, close the page.</p>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
<form method="post" action="/approve">
<input type="hidden" name="request" value="${esc(request)}">
<label for="key">Access key</label>
<input id="key" name="key" type="password" autocomplete="current-password" required autofocus>
<button type="submit">Allow</button>
</form>`);
}

/** The OAuth side: who may get a token, and what a token is. */
export function oauthProvider({ accessKey }) {
  const { seal, open } = signer(accessKey);
  const usedCodes = new Map(); // code id -> expiry; best effort, cleared on restart

  const tokensFor = (clientId) => ({
    access_token: seal("access", { c: clientId }, ACCESS_TTL),
    token_type: "bearer",
    expires_in: ACCESS_TTL,
    refresh_token: seal("refresh", { c: clientId }, REFRESH_TTL),
  });

  const provider = {
    clientsStore: {
      getClient(id) {
        const data = open("client", id);
        return data ? {
          client_id: id,
          client_name: data.n,
          redirect_uris: data.r,
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
        } : undefined;
      },
      registerClient(meta) {
        const id = seal("client", { n: String(meta.client_name || "").slice(0, 80), r: meta.redirect_uris.map(String) }, CLIENT_TTL);
        return { ...meta, client_secret: undefined, client_secret_expires_at: undefined, token_endpoint_auth_method: "none", client_id: id, client_id_issued_at: now() };
      },
    },

    async authorize(client, params, res) {
      const request = seal("request", { c: client.client_id, r: params.redirectUri, ch: params.codeChallenge, s: params.state }, REQUEST_TTL);
      res.set("Cache-Control", "no-store").type("html").send(keyForm(request, { client: client.client_name, to: new URL(params.redirectUri).host }));
    },

    async challengeForAuthorizationCode(client, code) {
      const data = open("code", code);
      if (!data || data.c !== client.client_id) throw new InvalidGrantError("The authorization code is not valid.");
      return data.ch;
    },

    async exchangeAuthorizationCode(client, code, _verifier, redirectUri) {
      const data = open("code", code);
      if (!data || data.c !== client.client_id || (redirectUri && redirectUri !== data.r) || usedCodes.has(data.id)) {
        throw new InvalidGrantError("The authorization code is not valid.");
      }
      for (const [id, exp] of usedCodes) if (exp < now()) usedCodes.delete(id);
      usedCodes.set(data.id, data.exp);
      return tokensFor(client.client_id);
    },

    async exchangeRefreshToken(client, refreshToken) {
      const data = open("refresh", refreshToken);
      if (!data || data.c !== client.client_id) throw new InvalidGrantError("The refresh token is not valid.");
      return tokensFor(client.client_id);
    },

    async verifyAccessToken(token) {
      const data = open("access", token);
      if (!data) throw new InvalidTokenError("The access token is not valid.");
      return { token, clientId: data.c, scopes: [], expiresAt: data.exp };
    },
  };

  /** Handles the access-key form: wrong key shows the form again, right key issues a code. */
  const wrong = new Map(); // address -> times of recent wrong keys
  function approve(req, res) {
    res.set("Cache-Control", "no-store");
    const request = open("request", req.body?.request);
    if (!request) return res.status(400).type("html").send(page("This request has expired", "<p>Go back to your assistant and connect again.</p>"));
    const client = provider.clientsStore.getClient(request.c);
    const recent = (wrong.get(req.ip) || []).filter((t) => t > now() - 15 * MINUTE);
    const show = (status, error) => res.status(status).type("html").send(keyForm(req.body.request, { client: client?.client_name, to: new URL(request.r).host, error }));
    if (recent.length >= MAX_WRONG_KEYS) return show(429, "Too many wrong keys. Wait 15 minutes.");
    if (!sameSecret(req.body.key, accessKey)) {
      wrong.set(req.ip, [...recent, now()]);
      return show(401, "That is not the access key.");
    }
    const back = new URL(request.r);
    back.searchParams.set("code", seal("code", { c: request.c, r: request.r, ch: request.ch, id: randomUUID() }, CODE_TTL));
    if (request.s) back.searchParams.set("state", request.s);
    res.redirect(302, back.href);
  }

  return { provider, approve };
}

/** The whole web app, without listening. `url` is the public address, e.g. https://x.run.app */
export function hostedApp({ url, accessKey }) {
  if (!accessKey || accessKey.length < 24) throw new Error("MANY_GMAIL_ACCESS_KEY must be set to at least 24 random characters.");
  const base = new URL(url);
  const mcpUrl = new URL("/mcp", base);
  const { provider, approve } = oauthProvider({ accessKey });

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // one proxy in front (Cloud Run), so req.ip is the caller
  app.use((_req, res, next) => {
    res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src https://lutenant.com; form-action 'self' https: http://localhost:* http://127.0.0.1:*" });
    next();
  });
  app.get("/health", (_req, res) => res.type("text").send("ok"));
  app.use(mcpAuthRouter({ provider, issuerUrl: base, resourceServerUrl: mcpUrl, resourceName: "many-gmail", clientRegistrationOptions: { clientIdGeneration: false } }));
  app.post("/approve", express.urlencoded({ extended: false, limit: "8kb" }), approve);

  const bearer = requireBearerAuth({ verifier: provider, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl) });
  app.post("/mcp", bearer, express.json({ limit: "1mb" }), async (req, res) => {
    try {
      // One fresh server per request: no sessions to keep, so any instance can answer.
      const server = createServer();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => {
        transport.close();
        server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  });
  app.all("/mcp", bearer, (_req, res) => res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }));
  return app;
}

/**
 * One server answering at several public addresses (say the cloud's own and your domain), so
 * a move to a new address does not cut off assistants still connected at the old one. Each
 * address gets its own sign-in pages; the caller's Host header picks one, the first by default.
 */
export function hostedApps({ urls, accessKey }) {
  const apps = urls.map((url) => ({ host: new URL(url).host.toLowerCase(), app: hostedApp({ url, accessKey }) }));
  if (apps.length === 1) return apps[0].app;
  const front = express();
  front.disable("x-powered-by");
  front.use((req, res, next) => (apps.find((a) => a.host === String(req.headers.host || "").toLowerCase()) || apps[0]).app(req, res, next));
  return front;
}

export function startHosted() {
  const url = process.env.MANY_GMAIL_URL;
  const urls = (url || "").split(/[\s,]+/).filter(Boolean);
  if (!urls.length) throw new Error("MANY_GMAIL_URL must be the public address of this server, e.g. https://many-gmail-123.europe-west1.run.app");
  if (!bundle()) console.error("Warning: MANY_GMAIL_BUNDLE is not set; using the settings folder on this machine.");
  loadConfig(); // fail at start-up, not on the first request, if the settings are broken
  const port = Number(process.env.PORT) || 8080;
  hostedApps({ urls, accessKey: process.env.MANY_GMAIL_ACCESS_KEY }).listen(port, () => console.error(`many-gmail hosted on port ${port} for ${urls.join(" and ")}`));
}
