// Where the shared service keeps each person's record: their settings and Google sign-ins.
// A record is encrypted as a whole before it leaves this process, so the database holds
// nothing readable: no addresses, no sign-ins.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

/** A 32-byte key for one purpose, derived from the service secret. */
export const deriveKey = (secret, purpose) => Buffer.from(hkdfSync("sha256", String(secret), "", `one-calendar ${purpose}`, 32));

/** The record id for a Google account: a hash, so ids say nothing about who it is. */
export const userId = (sub) => createHash("sha256").update(`user:${sub}`).digest("hex").slice(0, 40);

function seal(key, record) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(record), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

function open(key, sealed) {
  const raw = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
}

/** Records over any backend that can keep a string per id: { read, write, remove }. */
export function userStore(backend, secret) {
  const key = deriveKey(secret, "records");
  return {
    async get(id) {
      const sealed = await backend.read(id);
      return sealed ? open(key, sealed) : null;
    },
    put: (id, record) => backend.write(id, seal(key, record)),
    delete: (id) => backend.remove(id),
  };
}

/** Kept in memory: for tests and for trying the service on your own computer. */
export function memoryBackend() {
  const rows = new Map();
  return {
    rows,
    read: async (id) => rows.get(id) ?? null,
    write: async (id, value) => void rows.set(id, value),
    remove: async (id) => void rows.delete(id),
  };
}

/** Google Firestore over its REST interface, signed in as the server's own service account. */
export function firestoreBackend({ project, collection = "people" }) {
  const base = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${collection}`;
  let token = { value: "", expires: 0 };

  async function auth() {
    if (token.expires < Date.now() + 60_000) {
      const res = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", { headers: { "Metadata-Flavor": "Google" } });
      if (!res.ok) throw new Error(`Could not sign in to the database (${res.status}).`);
      const body = await res.json();
      token = { value: body.access_token, expires: Date.now() + body.expires_in * 1000 };
    }
    return { authorization: `Bearer ${token.value}` };
  }

  async function call(id, method, body) {
    const res = await fetch(`${base}/${id}`, { method, headers: { ...(await auth()), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`The database refused the request (${res.status}).`);
    return res.json();
  }

  return {
    read: async (id) => (await call(id, "GET"))?.fields?.v?.stringValue ?? null,
    write: async (id, value) => void (await call(id, "PATCH", { fields: { v: { stringValue: value }, at: { timestampValue: new Date().toISOString() } } })),
    remove: async (id) => void (await call(id, "DELETE")),
  };
}
