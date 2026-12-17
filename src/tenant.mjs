// Who a request is for. On your own computer, and on a private hosted server, there is one
// owner and this is empty. On a shared service each request runs inside withTenant(), and the
// settings, sign-ins and time zone come from that person's record instead of from disk.
import { AsyncLocalStorage } from "node:async_hooks";

const current = new AsyncLocalStorage();

/** The person this request is for, or null when the server has a single owner. */
export const tenant = () => current.getStore() || null;

/** Runs `fn` for one person: { id, config, tokens, client, zone, manageUrl, brand }. */
export const withTenant = (who, fn) => current.run(who, fn);
