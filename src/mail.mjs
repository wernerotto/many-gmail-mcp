import { randomUUID } from "node:crypto";
import { HubError, connectHint, mailMode, readsMail, settingsPlace } from "./config.mjs";
import { google, signIn } from "./google.mjs";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const MAX_BODY = 20_000;

const b64 = (text) => Buffer.from(text, "utf8").toString("base64");
const wrap = (text) => text.replace(/(.{76})/g, "$1\r\n");
const oneLine = (text) => String(text ?? "").replace(/[\r\n]+/g, " ").trim();

/* ---------- writing ---------- */

/** Header text: plain when ASCII, otherwise RFC 2047 encoded words of at most 75 characters. */
export function encodeHeader(text) {
  const clean = oneLine(text);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  const words = [];
  let part = "";
  for (const char of clean) {
    if (Buffer.byteLength(part + char) > 45) {
      words.push(part);
      part = "";
    }
    part += char;
  }
  words.push(part);
  return words.map((w) => `=?UTF-8?B?${b64(w)}?=`).join("\r\n ");
}

function addresses(list, field) {
  const out = [list ?? []].flat().map((a) => String(a).trim()).filter(Boolean);
  for (const address of out) {
    if (!ADDRESS.test(address)) throw new HubError(`"${address}" in ${field} is not an email address.`);
  }
  return out;
}

function part(type, text) {
  return [`Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64", "", wrap(b64(text))];
}

/**
 * Builds the full message text. `sender` is { email, name }: the account's own address or one
 * of its send-as addresses. `reply` threads it under an earlier message.
 */
export function buildMessage(sender, { to, cc, bcc, subject, body, html }, reply) {
  const toList = addresses(to, "to");
  const ccList = addresses(cc, "cc");
  const bccList = addresses(bcc, "bcc");
  const title = oneLine(subject) || (reply ? (/^re:/i.test(reply.subject) ? reply.subject : `Re: ${reply.subject}`) : "");
  if (!toList.length) throw new HubError("An email needs at least one address in \"to\".");
  if (!title) throw new HubError("An email needs a subject.");
  if (!String(body ?? "").trim()) throw new HubError("An email needs a body.");

  const name = sender.name ? `${/^[\x20-\x7e]*$/.test(sender.name) ? `"${sender.name.replace(/["\\\r\n]/g, "")}"` : encodeHeader(sender.name)} ` : "";
  const lines = [
    `From: ${name}<${sender.email}>`,
    `To: ${toList.join(", ")}`,
    ...(ccList.length ? [`Cc: ${ccList.join(", ")}`] : []),
    ...(bccList.length ? [`Bcc: ${bccList.join(", ")}`] : []),
    `Subject: ${encodeHeader(title)}`,
    ...(reply?.messageId ? [`In-Reply-To: ${oneLine(reply.messageId)}`, `References: ${oneLine(`${reply.references || ""} ${reply.messageId}`)}`] : []),
    "MIME-Version: 1.0",
  ];
  if (html) {
    const boundary = `mg-${randomUUID()}`;
    lines.push(
      `Content-Type: multipart/alternative; boundary="${boundary}"`, "",
      `--${boundary}`, ...part("text/plain", body),
      `--${boundary}`, ...part("text/html", html),
      `--${boundary}--`,
    );
  } else {
    lines.push(...part("text/plain", body));
  }
  return lines.join("\r\n");
}

const verified = new Set(); // "alias/address" pairs Gmail has confirmed this run

/**
 * Gmail quietly swaps an unknown From address for the account's main one. So an extra
 * address is only used after Gmail confirms it is a verified "Send mail as" address.
 */
async function checkSender(sender) {
  const { account, email } = sender;
  signIn(account); // fails on a missing or wrong sign-in before anything is built
  if (email.toLowerCase() === account.email.toLowerCase()) return;
  const key = `${account.alias}/${email.toLowerCase()}`;
  if (verified.has(key)) return;
  const list = await google(account, `${GMAIL}/settings/sendAs`);
  const hit = (list.sendAs || []).find((s) => s.sendAsEmail.toLowerCase() === email.toLowerCase());
  if (!hit || !(hit.isPrimary || hit.verificationStatus === "accepted")) {
    throw new HubError(`${email} is not a verified "Send mail as" address on "${account.alias}" (${account.email}). Add it in Gmail > Settings > Accounts first. Nothing was sent.`);
  }
  verified.add(key);
}

const header = (message, name) => message.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";

/** What a reply needs from the message it answers. */
async function replyTo(account, messageId) {
  if (!messageId) return null;
  needsReading(account);
  const fields = ["Message-ID", "References", "Subject"].map((h) => `metadataHeaders=${h}`).join("&");
  const original = await google(account, `${GMAIL}/messages/${encodeURIComponent(messageId)}?format=metadata&${fields}`);
  return {
    threadId: original.threadId,
    messageId: header(original, "Message-ID"),
    references: header(original, "References"),
    subject: header(original, "Subject") || "(no subject)",
  };
}

async function prepare(sender, mail) {
  await checkSender(sender);
  const reply = await replyTo(sender.account, mail.reply_to_message_id);
  const raw = Buffer.from(buildMessage(sender, mail, reply), "utf8").toString("base64url");
  return { raw, ...(reply ? { threadId: reply.threadId } : {}) };
}

export async function createDraft(sender, mail) {
  if (mailMode(sender.account) === "off") throw new HubError(`Mail is switched off for "${sender.account.alias}" in config.json.`);
  const draft = await google(sender.account, `${GMAIL}/drafts`, { method: "POST", body: { message: await prepare(sender, mail) } });
  return { draftId: draft.id, from: sender.email };
}

export async function sendEmail(sender, mail) {
  const mode = mailMode(sender.account);
  if (mode !== "send") {
    throw new HubError(`"${sender.account.alias}" is set to ${mode === "draft" ? "drafts only: use create_draft instead" : "no mail"} in config.json. Nothing was sent.`);
  }
  const sent = await google(sender.account, `${GMAIL}/messages/send`, { method: "POST", body: await prepare(sender, mail) });
  return { messageId: sent.id, threadId: sent.threadId, from: sender.email };
}

/* ---------- reading ---------- */

function needsReading(account) {
  if (!readsMail(account)) {
    throw new HubError(`Reading mail is off for "${account.alias}". To allow it, switch on reading mail for the account ${settingsPlace()}. ${connectHint(account.alias)}`);
  }
}

/** The newest messages matching a Gmail search, as short summaries. */
export async function searchMail(account, query, max = 10) {
  needsReading(account);
  const list = await google(account, `${GMAIL}/messages?${new URLSearchParams({ q: query || "", maxResults: String(max) })}`);
  const fields = ["From", "To", "Subject"].map((h) => `metadataHeaders=${h}`).join("&");
  const messages = await Promise.all((list.messages || []).map((m) => google(account, `${GMAIL}/messages/${m.id}?format=metadata&${fields}`)));
  return messages.map((m) => ({
    account: account.alias,
    id: m.id,
    date: Number(m.internalDate),
    from: header(m, "From"),
    to: header(m, "To"),
    subject: header(m, "Subject") || "(no subject)",
    snippet: decodeEntities(m.snippet || ""),
    unread: (m.labelIds || []).includes("UNREAD"),
  }));
}

const decode = (data) => Buffer.from(data || "", "base64url").toString("utf8");

const decodeEntities = (text) => text
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

export function htmlToText(html) {
  return decodeEntities(html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, ""))
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*/g, "\n\n").trim();
}

/** The readable text of a message and the names of its attachments. */
export function bodyOf(payload) {
  const found = { plain: [], html: [], files: [] };
  (function walk(p) {
    if (!p) return;
    if (p.filename) found.files.push(p.filename);
    else if (p.mimeType === "text/plain" && p.body?.data) found.plain.push(decode(p.body.data));
    else if (p.mimeType === "text/html" && p.body?.data) found.html.push(decode(p.body.data));
    (p.parts || []).forEach(walk);
  })(payload);
  const text = found.plain.length ? found.plain.join("\n").trim() : htmlToText(found.html.join("\n"));
  return { text, files: found.files };
}

export async function readMail(account, id) {
  needsReading(account);
  const m = await google(account, `${GMAIL}/messages/${encodeURIComponent(id)}?format=full`);
  const { text, files } = bodyOf(m.payload);
  return {
    account: account.alias,
    id: m.id,
    date: Number(m.internalDate),
    from: header(m, "From"),
    replyTo: header(m, "Reply-To"),
    to: header(m, "To"),
    cc: header(m, "Cc"),
    subject: header(m, "Subject") || "(no subject)",
    text: text.length > MAX_BODY ? `${text.slice(0, MAX_BODY)}\n[cut: the message is longer]` : text,
    files,
  };
}
