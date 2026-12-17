#!/usr/bin/env node
// many-gmail                     run the MCP server (what an MCP client starts)
// many-gmail connect <alias>     sign an account in; adds it to config.json if it is new
// many-gmail status              show which accounts are connected
// many-gmail remove <alias>      forget an account's saved sign-in
// many-gmail busy-copies         copy busy times between calendars (--dry-run, --remove)
// many-gmail calendars <alias>   list an account's calendars and their ids
// many-gmail serve-http          run the hosted server (see docs/hosting.md)
// many-gmail bundle              print settings and sign-ins as one secret for the hosted server
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { listCalendars, syncBusyCopies } from "./calendar.mjs";
import { CLI, CONFIG_PATH, HOME, HubError, MAX_ACCOUNTS, checkConfig, loadConfig, resolveAccount, saveConfig } from "./config.mjs";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { TOKEN_URL, loadClient, readToken, removeToken, saveToken, scopesFor } from "./google.mjs";

const url64 = (buffer) => buffer.toString("base64url");

function openBrowser(url) {
  const [cmd, args] = process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
    : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  } catch { /* the address is printed as well */ }
}

/** Waits for Google to send the browser back to this computer with a code. */
function waitForCode(state) {
  let server;
  const code = new Promise((resolve, reject) => {
    server = createServer((req, res) => {
      const q = new URL(req.url, "http://127.0.0.1").searchParams;
      if (!q.has("code") && !q.has("error")) return res.writeHead(404).end();
      const ok = q.get("state") === state && q.has("code");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<p style="font:16px system-ui;margin:3em">${ok ? "Connected. You can close this tab." : "That did not work. Go back to the terminal."}</p>`);
      if (ok) resolve(q.get("code"));
      else reject(new HubError(`Google sign-in failed: ${q.get("error") || "the reply did not match this request"}`));
    });
    setTimeout(() => reject(new HubError("No sign-in within five minutes.")), 300_000).unref();
  });
  code.catch(() => {}).finally(() => server.close());
  return new Promise((ready) => server.listen(0, "127.0.0.1", () => ready({ port: server.address().port, code })));
}

async function connect(config, account) {
  const client = loadClient();
  const state = url64(randomBytes(16));
  const verifier = url64(randomBytes(48));
  const { port, code } = await waitForCode(state);
  const redirect = `http://127.0.0.1:${port}`;

  const ask = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  ask.search = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirect,
    response_type: "code",
    scope: scopesFor(account).join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: url64(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
    ...(account.email ? { login_hint: account.email } : {}),
  });
  console.log(`\nSign in as ${account.email || `your "${account.alias}" account`} in the browser window that opens.`);
  console.log(`If nothing opens, paste this into the browser:\n\n${ask}\n`);
  openBrowser(ask.toString());

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      client_id: client.id,
      client_secret: client.secret,
      code: await code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: redirect,
    }),
  });
  const token = await res.json();
  if (!res.ok) throw new HubError(`Google refused the sign-in: ${token.error_description || token.error}`);

  const who = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { authorization: `Bearer ${token.access_token}` },
  }).then((r) => r.json());
  if (!who.email) throw new HubError("Google did not say which account signed in.");

  if (account.email && who.email.toLowerCase() !== account.email.toLowerCase()) {
    throw new HubError(`You signed in as ${who.email}, but "${account.alias}" is ${account.email}. Nothing was saved. Try again with the right account.`);
  }
  const granted = (token.scope || "").split(" ");
  const missing = scopesFor(account).filter((s) => s.includes("/auth/") && !granted.includes(s));
  if (missing.length) {
    throw new HubError(`Some boxes were left unticked on Google's screen (${missing.map((s) => s.split("/").pop()).join(", ")}). Nothing was saved. Try again and tick them all.`);
  }
  if (!token.refresh_token) throw new HubError("Google gave no long-lived sign-in. Try again.");

  if (!account.email) {
    account.email = who.email;
    checkConfig(config); // the address must not already belong to another alias
    saveConfig(config);
  }
  saveToken(account.alias, { email: who.email, refresh_token: token.refresh_token, connected: new Date().toISOString() });
  console.log(`Connected "${account.alias}" as ${who.email}.`);
}

function status(config) {
  console.log(`Settings folder: ${HOME}\n`);
  if (!config.accounts.length) return console.log(`No accounts yet. Run: ${CLI} connect <alias>`);
  for (const account of config.accounts) {
    const token = readToken(account.alias);
    const state = !token ? "not connected"
      : token.email.toLowerCase() !== (account.email || "").toLowerCase() ? `WRONG ACCOUNT (signed in as ${token.email})`
        : `connected ${token.connected.slice(0, 10)}`;
    console.log(`${account.alias.padEnd(12)} ${(account.email || "(address not set)").padEnd(32)} ${state}`);
  }
}

/** The account for an alias; a new alias is added to config.json, up to the limit. */
function accountFor(config, alias) {
  const known = config.accounts.find((a) => a.alias === alias);
  if (known) return known;
  if (!/^[a-z0-9-]+$/.test(alias || "")) throw new HubError(`Give a short name for the account, e.g. ${CLI} connect work (lower-case letters, digits, dashes).`);
  if (config.accounts.length >= MAX_ACCOUNTS) throw new HubError(`There are already ${MAX_ACCOUNTS} accounts, the most allowed. Remove one from ${CONFIG_PATH} first.`);
  const account = { alias, email: "", use_for: [] };
  config.accounts.push(account);
  return account;
}

const [command = "serve", arg] = process.argv.slice(2);

if (command === "serve") {
  const { createServer } = await import("./server.mjs");
  await createServer().connect(new StdioServerTransport());
  console.error("many-gmail ready");
} else if (command === "serve-http") {
  const { startHosted } = await import("./hosted.mjs");
  startHosted();
} else if (command === "serve-service") {
  const { startService } = await import("./service.mjs");
  startService();
} else {
  try {
    const config = loadConfig();
    if (command === "status") {
      status(config);
    } else if (command === "remove") {
      const account = resolveAccount(config, arg);
      removeToken(account.alias);
      console.log(`Removed the saved sign-in for "${account.alias}". To cut access fully, also remove the app at myaccount.google.com/permissions.`);
    } else if (command === "connect") {
      const account = accountFor(config, arg);
      await connect(config, account);
      if (!(account.use_for || []).length) console.log(`Tip: add what this account is for under "use_for" in ${CONFIG_PATH}, e.g. ["coaching"].`);
    } else if (command === "bundle") {
      // Holds every sign-in, so it is only ever written to a pipe or a file, never the screen.
      if (process.stdout.isTTY) throw new HubError(`This prints your sign-ins. Send it straight to a secret store, e.g.: ${CLI} bundle | gcloud secrets versions add many-gmail-bundle --data-file=-`);
      const tokens = Object.fromEntries(config.accounts.map((a) => [a.alias, readToken(a.alias)]).filter(([, t]) => t));
      if (!Object.keys(tokens).length) throw new HubError(`No account is connected yet. Run: ${CLI} connect <alias>`);
      const { settings: _filled, raw, ...rest } = config;
      await new Promise((done) => process.stdout.write(JSON.stringify({ config: { ...rest, ...(raw.settings ? { settings: raw.settings } : {}) }, client: loadClient(), tokens }), done));
      console.error(`Bundled ${Object.keys(tokens).length} connected account(s): ${Object.keys(tokens).join(", ")}`);
    } else if (command === "busy-copies") {
      const lines = await syncBusyCopies(config, { dryRun: arg === "--dry-run", remove: arg === "--remove" });
      console.log(lines.join("\n"));
    } else if (command === "calendars") {
      // Ids to put under "calendars" (to read) or "busy_calendars" (to receive busy copies).
      for (const c of await listCalendars(accountFor(config, arg))) {
        console.log(`${c.id}\n    ${c.name}${c.primary ? ", main calendar" : ""}, ${c.own ? "yours" : c.writable ? "shared, you can add to it" : "shared, read only"}`);
      }
    } else {
      console.log(`Usage: ${CLI} [serve] | connect <alias> | status | remove <alias> | calendars <alias> | busy-copies [--dry-run | --remove] | bundle | serve-http`);
      process.exit(command === "help" || command === "--help" ? 0 : 1);
    }
    process.exit(0);
  } catch (error) {
    console.error(error instanceof HubError ? `\n${error.message}` : error);
    process.exit(1);
  }
}
