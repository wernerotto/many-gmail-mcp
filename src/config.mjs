import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { tenant } from "./tenant.mjs";

/** Where the config, the OAuth client and the saved sign-ins live. Never inside the package. */
export const HOME = process.env.MANY_GMAIL_HOME || join(homedir(), ".many-gmail");
export const CONFIG_PATH = join(HOME, "config.json");
export const MAX_ACCOUNTS = 5;
export const CLI = "many-gmail";
export const MAX_LINKS = 5;
/** Hosts the shared service will fetch a calendar link from: it must never be made to call anything else. */
const HOSTED_LINK_HOSTS = ["icloud.com"];

/** What to tell someone who must connect or reconnect an account. */
export const connectHint = (alias) => (tenant() ? `Open ${tenant().manageUrl} to connect or change accounts.` : `Run: ${CLI} connect ${alias || "<alias>"}`);
/** Where an account's options are changed. */
export const settingsPlace = () => (tenant() ? `at ${tenant().manageUrl}` : "in config.json");

/**
 * Hosted mode: everything the server needs (config, OAuth client, sign-ins) arrives in one
 * environment variable made by `many-gmail bundle`, and nothing is written to disk.
 */
export function bundle() {
  if (!process.env.MANY_GMAIL_BUNDLE) return null;
  try {
    return JSON.parse(process.env.MANY_GMAIL_BUNDLE);
  } catch {
    throw new HubError("MANY_GMAIL_BUNDLE is not valid JSON. Make it again with: many-gmail bundle");
  }
}

/**
 * The address of a calendar published as a link, or a HubError saying what is wrong with it.
 * "webcal://" is how calendar apps write "https://". On the shared service only known
 * calendar hosts pass.
 */
export function linkUrl(text, { hosted = Boolean(tenant()) } = {}) {
  let url;
  try {
    url = new URL(String(text ?? "").trim().replace(/^webcal:\/\//i, "https://"));
  } catch {
    throw new HubError("That is not a link. Paste the whole address, starting with webcal:// or https://.");
  }
  if (url.protocol !== "https:" || url.username || url.password) throw new HubError("A calendar link must start with webcal:// or https:// and carry no password.");
  const host = url.hostname.toLowerCase();
  if (hosted && !HOSTED_LINK_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    throw new HubError("Only iCloud calendar links can be added here: the address must be at icloud.com.");
  }
  return url.href;
}

/** Everything whose calendar is read: the Google accounts, then the calendars added as links. */
export const sources = (config) => [...config.accounts, ...(config.links || [])];

const MAIL_MODES = ["send", "draft", "off"];
const CALENDAR_MODES = ["read", "book", "off"];
const CLOCK = /^([01]?\d|2[0-4]):[0-5]\d$/;

/** An error whose message is meant to be read by the person using the tools. */
export class HubError extends Error {}

export function loadConfig(path = CONFIG_PATH) {
  if (tenant()) return checkConfig(tenant().config);
  if (bundle()) return checkConfig(bundle().config);
  if (!existsSync(path)) return checkConfig({ accounts: [] });
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new HubError(`${path} is not valid JSON: ${error.message}`);
  }
  return checkConfig(parsed);
}

/** Writes only what the user set, not the filled-in defaults. */
export function saveConfig(config, path = CONFIG_PATH) {
  if (tenant()) throw new HubError(`Settings are changed ${settingsPlace()}.`);
  if (bundle()) throw new HubError("Settings cannot be changed on the hosted server. Change them on your computer and deploy the bundle again.");
  mkdirSync(HOME, { recursive: true });
  const { settings: _defaults, raw, ...rest } = config;
  writeFileSync(path, JSON.stringify({ ...rest, ...(raw?.settings ? { settings: raw.settings } : {}) }, null, 2) + "\n");
}

/** "send" (default): drafts and sending. "draft": drafts only. "off": no mail access at all. */
export const mailMode = (account) => account.mail || "send";
/** Reading and searching the inbox is off unless asked for. */
export const readsMail = (account) => account.read_mail === true;
/** "read" (default): see events. "book": also create events and busy copies. "off": left out. */
export const calendarMode = (account) =>
  account.calendar === false ? "off" : account.calendar === true || account.calendar === undefined ? "read" : account.calendar;

/** Every address an account can send from, each with the names that route to it. */
function senders(account) {
  return [
    { account, email: account.email, name: account.name, names: [account.alias, account.email, ...(account.use_for || [])] },
    ...(account.send_as || []).map((s) => ({ account, email: s.email, name: s.name || account.name, names: [s.email, ...(s.use_for || [])] })),
  ];
}

export function checkConfig(config) {
  if (!Array.isArray(config.accounts)) throw new HubError("config.json needs an \"accounts\" list.");
  if (config.accounts.length > MAX_ACCOUNTS) {
    throw new HubError(`config.json lists ${config.accounts.length} accounts; the most is ${MAX_ACCOUNTS}.`);
  }
  const seen = new Map();
  for (const account of config.accounts) {
    const where = `"${account.alias}"`;
    if (!/^[a-z0-9-]+$/.test(account.alias || "")) {
      throw new HubError(`Account alias ${where} must be lower-case letters, digits or dashes.`);
    }
    if (!MAIL_MODES.includes(mailMode(account))) throw new HubError(`${where}: "mail" must be one of ${MAIL_MODES.join(", ")}.`);
    if (!CALENDAR_MODES.includes(calendarMode(account))) throw new HubError(`${where}: "calendar" must be one of ${CALENDAR_MODES.join(", ")}.`);
    if (account.calendars !== undefined && !Array.isArray(account.calendars)) throw new HubError(`${where}: "calendars" must be a list of calendar ids.`);
    if (account.busy_calendars !== undefined && !Array.isArray(account.busy_calendars)) throw new HubError(`${where}: "busy_calendars" must be a list of calendar ids.`);
    if (account.busy_calendars?.length && calendarMode(account) !== "book") throw new HubError(`${where}: "busy_calendars" needs "calendar": "book".`);
    if (account.send_as !== undefined && (!Array.isArray(account.send_as) || account.send_as.some((s) => !s?.email))) {
      throw new HubError(`${where}: "send_as" must be a list of { "email": ... } entries.`);
    }
    if (account.send_as?.length && mailMode(account) === "off") throw new HubError(`${where}: "send_as" needs mail switched on.`);
    for (const sender of senders(account)) {
      for (const name of sender.names.filter(Boolean)) {
        const key = name.toLowerCase();
        const owner = `${account.alias}/${sender.email}`;
        if (seen.has(key) && seen.get(key) !== owner) {
          throw new HubError(`"${name}" points at two senders (${seen.get(key)} and ${owner}). Each name may route to one only.`);
        }
        seen.set(key, owner);
      }
    }
  }

  if (config.links !== undefined && !Array.isArray(config.links)) throw new HubError("\"links\" must be a list of { \"alias\": ..., \"link\": ... } entries.");
  if ((config.links || []).length > MAX_LINKS) throw new HubError(`There are ${config.links.length} calendar links; the most is ${MAX_LINKS}.`);
  const names = new Set(config.accounts.map((a) => a.alias));
  for (const link of config.links || []) {
    if (!/^[a-z0-9-]+$/.test(link?.alias || "")) throw new HubError(`The short name of a calendar link ("${link?.alias}") must be lower-case letters, digits or dashes.`);
    if (names.has(link.alias)) throw new HubError(`"${link.alias}" is used twice. Each account and calendar link needs its own short name.`);
    names.add(link.alias);
    linkUrl(link.link);
  }

  const given = config.settings || {};
  const settings = {
    working_hours: { start: "09:00", end: "18:00", ...given.working_hours },
    weekends: given.weekends ?? false,
    default_days: given.default_days ?? 7,
    slot_minutes: given.slot_minutes ?? 30,
    busy_copy_days: given.busy_copy_days ?? 60,
    ignore_markers: given.ignore_markers ?? [],
    busy_name: String(given.busy_name ?? "").trim().slice(0, 40),
    busy_titles: given.busy_titles === true,
  };
  for (const edge of ["start", "end"]) {
    if (!CLOCK.test(settings.working_hours[edge])) throw new HubError(`settings.working_hours.${edge} must be a time such as 09:00.`);
  }
  const whole = (name, min, max) => {
    if (!Number.isInteger(settings[name]) || settings[name] < min || settings[name] > max) {
      throw new HubError(`settings.${name} must be a whole number from ${min} to ${max}.`);
    }
  };
  whole("default_days", 1, 366);
  whole("slot_minutes", 5, 720);
  whole("busy_copy_days", 1, 366);
  if (!Array.isArray(settings.ignore_markers)) throw new HubError("settings.ignore_markers must be a list.");
  return { ...config, settings, raw: { settings: config.settings } };
}

/**
 * Finds the sender for an alias ("work"), an address or a purpose ("coaching"): the account
 * and the exact address to send from. There is no default: mail must never go out from a
 * guessed address.
 */
export function resolveSender(config, from) {
  if (!config.accounts.length) throw new HubError(`No accounts yet. ${connectHint()}`);
  const want = String(from ?? "").trim().toLowerCase();
  const hit = want && config.accounts.flatMap(senders).find((s) => s.names.some((n) => n && n.toLowerCase() === want));
  if (!hit) throw new HubError(`No account matches "${from}". Use one of: ${describeAccounts(config)}.`);
  return { account: hit.account, email: hit.email, name: hit.name };
}

export const resolveAccount = (config, name) => resolveSender(config, name).account;

export function describeAccounts(config) {
  if (!config.accounts.length) return "none yet";
  return config.accounts.flatMap(senders).map((s) => {
    const uses = s.names.filter((n) => n && n !== s.email && n !== s.account.alias);
    const label = s.email === s.account.email ? `"${s.account.alias}"` : `extra address on "${s.account.alias}"`;
    return `${label} (${s.email || "address not set"}${uses.length ? ` for ${uses.join(", ")}` : ""})`;
  }).join("; ");
}
