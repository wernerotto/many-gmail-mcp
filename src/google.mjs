import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOME, HubError, bundle, calendarMode, connectHint, mailMode, readsMail, settingsPlace } from "./config.mjs";
import { tenant } from "./tenant.mjs";

export const TOKEN_URL = "https://oauth2.googleapis.com/token";

const AUTH = "https://www.googleapis.com/auth";

/** Only what the account's settings need. "email" is there to confirm who signed in. */
export function scopesFor(account) {
  return [
    "openid",
    "email",
    ...(mailMode(account) !== "off" ? [`${AUTH}/gmail.compose`] : []), // create drafts and send
    ...(readsMail(account) ? [`${AUTH}/gmail.readonly`] : []), // search and read
    ...(account.send_as?.length ? [`${AUTH}/gmail.settings.basic`] : []), // confirm send-as addresses
    ...(calendarMode(account) !== "off" ? [`${AUTH}/calendar.readonly`] : []),
    ...(calendarMode(account) === "book" ? [`${AUTH}/calendar.events`] : []), // create events and busy copies
  ];
}

export function loadClient() {
  if (tenant()) return tenant().client;
  if (bundle()) return bundle().client;
  const path = join(HOME, "oauth-client.json");
  if (!existsSync(path)) {
    throw new HubError(`Missing ${path}. Download the OAuth "Desktop app" client from Google Cloud and save it there (see README).`);
  }
  const file = JSON.parse(readFileSync(path, "utf8"));
  const client = file.installed || file.web || file;
  if (!client.client_id || !client.client_secret) {
    throw new HubError(`${path} has no client_id and client_secret.`);
  }
  return { id: client.client_id, secret: client.client_secret };
}

const tokenPath = (alias) => join(HOME, "tokens", `${alias}.json`);

export function readToken(alias) {
  if (tenant()) return tenant().tokens?.[alias] || null;
  if (bundle()) return bundle().tokens?.[alias] || null;
  const path = tokenPath(alias);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}

const localOnly = () => {
  if (tenant()) throw new HubError(`Accounts are connected ${settingsPlace()}.`);
  if (bundle()) throw new HubError("Accounts are connected on your computer, not on the hosted server. Connect there, then deploy the bundle again.");
};

export function saveToken(alias, token) {
  localOnly();
  mkdirSync(join(HOME, "tokens"), { recursive: true });
  writeFileSync(tokenPath(alias), JSON.stringify(token, null, 2) + "\n", { mode: 0o600 });
}

export function removeToken(alias) {
  localOnly();
  rmSync(tokenPath(alias), { force: true });
}

const reconnect = (account) => connectHint(account.alias);

/** The saved sign-in for an account, checked against the address config.json expects. */
export function signIn(account) {
  const token = readToken(account.alias);
  if (!token) throw new HubError(`"${account.alias}" is not connected. ${reconnect(account)}`);
  if (!account.email || token.email.toLowerCase() !== account.email.toLowerCase()) {
    throw new HubError(`"${account.alias}" is signed in as ${token.email} but its settings say ${account.email || "no address"}. ${reconnect(account)}`);
  }
  return token;
}

const live = new Map(); // person and alias -> { value, expires }
const liveKey = (account) => `${tenant()?.id || ""}|${account.alias}`;

async function accessToken(account) {
  const token = signIn(account);
  const cached = live.get(liveKey(account));
  if (cached && cached.expires > Date.now() + 60_000) return cached.value;

  const client = loadClient();
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      client_id: client.id,
      client_secret: client.secret,
      refresh_token: token.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (body.error === "invalid_grant") {
      throw new HubError(`Google no longer accepts the sign-in for "${account.alias}" (expired or revoked). ${reconnect(account)}`);
    }
    throw new HubError(`Could not refresh the sign-in for "${account.alias}": ${body.error_description || body.error || res.status}`);
  }
  if (live.size > 5000) for (const [key, entry] of live) if (entry.expires < Date.now()) live.delete(key);
  live.set(liveKey(account), { value: body.access_token, expires: Date.now() + body.expires_in * 1000 });
  return body.access_token;
}

/** Calls a Google API as the given account and returns the parsed JSON. */
export async function google(account, url, { method = "GET", body } = {}) {
  const res = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${await accessToken(account)}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint = res.status === 403 ? ` If this account's settings changed since it was connected, reconnect it. ${reconnect(account)}` : "";
    throw new HubError(`Google refused the request for "${account.alias}" (${res.status}): ${data.error?.message || "no detail"}.${hint}`);
  }
  return data;
}
