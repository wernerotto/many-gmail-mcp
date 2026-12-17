// Hosted mode end to end on this machine with made-up settings: sign-in, token checks and the
// MCP tools over HTTP are all real; nothing reaches Google.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash, randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const KEY = randomBytes(24).toString("base64url");
process.env.MANY_GMAIL_BUNDLE = JSON.stringify({ config: { accounts: [{ alias: "one", email: "one@example.com", use_for: ["coaching"] }] }, client: { id: "x", secret: "y" }, tokens: {} });
const { hostedApp, hostedApps, signer } = await import("../src/hosted.mjs");

test("hosted mode: nothing without the access key, everything with it", async () => {
const server = hostedApp({ url: "http://localhost:8791", accessKey: KEY }).listen(8791);
const base = "http://localhost:8791";
const say = (label, ok, extra = "") => assert.ok(ok, `${label}${extra ? ` (${extra})` : ""}`);
try {
  let r = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  say("no token is refused", r.status === 401, `${r.status}, points to ${(r.headers.get("www-authenticate") || "").includes("oauth-protected-resource") ? "sign-in details" : "nothing"}`);
  r = await fetch(`${base}/mcp`, { method: "POST", headers: { authorization: "Bearer made.up", "content-type": "application/json" }, body: "{}" });
  say("made-up token is refused", r.status === 401);
  const meta = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
  say("sign-in details are published", meta.authorization_endpoint === `${base}/authorize` && meta.registration_endpoint === `${base}/register`);
  const redirect = "http://localhost:9999/callback";
  const client = await (await fetch(meta.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Check <b>app</b>", redirect_uris: [redirect], token_endpoint_auth_method: "none" }) })).json();
  say("a client can register", Boolean(client.client_id) && !client.client_secret);
  const verifier = randomBytes(32).toString("base64url");
  const ask = new URL(meta.authorization_endpoint);
  ask.search = new URLSearchParams({ response_type: "code", client_id: client.client_id, redirect_uri: redirect, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "st8" });
  const html = await (await fetch(ask)).text();
  const request = /name="request" value="([^"]+)"/.exec(html)?.[1];
  say("the approval page asks for the key and escapes the app name", Boolean(request) && html.includes("&#60;b&#62;") && !html.includes("<b>app"));
  const post = (key, req = request) => fetch(`${base}/approve`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ request: req, key }) });
  say("a wrong key is refused", (await post("wrong-key")).status === 401);
  say("a tampered request is refused", (await post(KEY, request.slice(0, -2) + "xx")).status === 400);
  r = await post(KEY);
  const back = new URL(r.headers.get("location") || "http://none");
  const code = back.searchParams.get("code");
  say("the right key sends back a code", r.status === 302 && back.origin + back.pathname === redirect && back.searchParams.get("state") === "st8" && Boolean(code));
  const token = (body) => fetch(meta.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: client.client_id, ...body }) });
  say("a wrong verifier gets no token", (await token({ grant_type: "authorization_code", code, code_verifier: "not-the-verifier-not-the-verifier-not-the-verifier", redirect_uri: redirect })).status === 400);
  const tokens = await (await token({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect })).json();
  say("the code becomes tokens", Boolean(tokens.access_token && tokens.refresh_token));
  say("a code works once only", (await token({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect })).status === 400);
  say("a refresh token is not accepted as an access token", (await fetch(`${base}/mcp`, { method: "POST", headers: { authorization: `Bearer ${tokens.refresh_token}`, "content-type": "application/json" }, body: "{}" })).status === 401);
  const again = await (await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token })).json();
  say("refresh gives a new access token", Boolean(again.access_token));
  const mcp = new Client({ name: "check", version: "0" });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${again.access_token}` } } }));
  const tools = (await mcp.listTools()).tools.map((t) => t.name);
  say("tools are listed over HTTP", tools.length === 11 && tools.includes("calendar_data"), tools.length + " tools");
  const list = await mcp.callTool({ name: "list_accounts", arguments: {} });
  say("a tool answers over HTTP", /one: one@example.com.*NOT CONNECTED/.test(list.content[0].text), list.content[0].text);
  const slot = await mcp.callTool({ name: "check_slot", arguments: { start: "2026-12-17T14:00", end: "2026-12-17T15:00" } });
  say("an unread calendar is never called free", slot.content[0].text.startsWith("CANNOT CONFIRM"));
  await mcp.close();
  say("a token signed with another key is refused", signer("some-other-access-key-000000").open("access", again.access_token) === null);
} finally { server.close(); }
});

test("hosted mode refuses to start with a short access key", () => {
  assert.throws(() => hostedApp({ url: "http://localhost:8791", accessKey: "short" }), /at least 24/);
});

test("several addresses: each gets its own sign-in pages, picked by the Host header", async () => {
  const http = await import("node:http");
  const two = hostedApps({ urls: ["https://one.example", "https://two.example"], accessKey: KEY }).listen(8792);
  const issuer = (host) => new Promise((resolve, reject) => {
    http.get({ port: 8792, path: "/.well-known/oauth-authorization-server", headers: host ? { host } : {} }, (res) => {
      let body = ""; res.on("data", (c) => (body += c)); res.on("end", () => resolve(JSON.parse(body).issuer));
    }).on("error", reject);
  });
  try {
    assert.equal(await issuer("one.example"), "https://one.example/");
    assert.equal(await issuer("two.example"), "https://two.example/");
    assert.equal(await issuer("other.example"), "https://one.example/");
  } finally { two.close(); }
});
