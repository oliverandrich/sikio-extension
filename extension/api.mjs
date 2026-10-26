// SPDX-License-Identifier: AGPL-3.0-or-later

// Client for Sikio's extension API v1. See docs/api.md in the Sikio repository.

// Sikio reads a page for up to 30 seconds during lookup, subscribe and add.
const TIMEOUT_MS = 45_000;
// The manifest's optional_host_permissions name exactly these.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * A failed request. `status` is the HTTP status, or 0 without a response. `code` is the API's
 * error code, or one of `server_error` (an error response without a code), `invalid_response`
 * (a success response without the expected JSON), `unreachable`, `timeout` and
 * `invalid_instance`. `retryAfter` holds the seconds of `Retry-After`, otherwise null.
 */
export class ApiError extends Error {
  constructor(status, code, { retryAfter = null, cause } = {}) {
    const reason = status ? `${status} ${code}` : code;
    super(`Sikio request failed: ${reason}`, { cause });
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

/**
 * Returns the API of the instance at `instance`, an https address or http on the local machine.
 * `token`, when given, authorizes every request. `fetch` defaults to the global one.
 */
export function createClient(instance, { token, fetch = globalThis.fetch } = {}) {
  const base = new URL("api/v1/", instanceBase(instance));

  async function request(method, path, body) {
    const headers = { accept: "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";

    let response;
    try {
      response = await fetch(new URL(path, base), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        // A redirected POST arrives as a GET without its body.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (cause) {
      throw new ApiError(0, cause?.name === "TimeoutError" ? "timeout" : "unreachable", { cause });
    }

    const json = await response.json().catch(() => null);

    if (!response.ok) {
      const code = typeof json?.error === "string" ? json.error : "server_error";
      throw new ApiError(response.status, code, { retryAfter: retryAfter(response) });
    }

    if (json === null || typeof json !== "object") {
      throw new ApiError(response.status, "invalid_response");
    }

    return { status: response.status, json };
  }

  return {
    async exchange(code, verifier, redirectUri) {
      const body = { code, code_verifier: verifier, redirect_uri: redirectUri };
      const { status, json } = await request("POST", "token", body);
      if (typeof json.token !== "string" || json.token === "") {
        throw new ApiError(status, "invalid_response");
      }
      return json.token;
    },

    /** Returns the sent `feed_urls` and `channel_ids` the account subscribes to. */
    async match(feedUrls, channelIds) {
      const body = { feed_urls: feedUrls, channel_ids: channelIds };
      return (await request("POST", "subscriptions/match", body)).json;
    },

    async lookup(url) {
      return (await request("POST", "lookup", { url })).json;
    },

    // A new subscription returns 201, one the account had returns 200.
    async subscribe(feedUrl) {
      const { status, json } = await request("POST", "subscriptions", { feed_url: feedUrl });
      return { subscription: json.subscription, created: status === 201 };
    },

    async add(url, at) {
      return (await request("POST", "items", { url, at })).json.item;
    },
  };
}

/**
 * Returns the instance address with a trailing slash, so paths resolve below it, and without
 * query, fragment or credentials. Throws an `invalid_instance` ApiError for anything but https,
 * or http on the local machine.
 */
export function instanceBase(instance) {
  const url = URL.parse(instance ?? "");
  const local = url?.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
  const secure = url?.protocol === "https:" || local;
  if (!secure) throw new ApiError(0, "invalid_instance");

  return new URL(url.pathname.replace(/\/?$/, "/"), url.origin);
}

/** Returns the host permission pattern for an instance base. A match pattern carries no port. */
export function hostPattern(base) {
  return `${base.protocol}//${base.hostname}/*`;
}

// `Retry-After` holds seconds or an HTTP date.
function retryAfter(response) {
  const value = response.headers.get("retry-after")?.trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value);

  // An HTTP date ends in GMT. Date.parse alone also reads "-5" as a year.
  const at = value.endsWith("GMT") ? Date.parse(value) : Number.NaN;
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}
