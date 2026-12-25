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
  status: number;
  code: string;
  retryAfter: number | null;

  constructor(
    status: number,
    code: string,
    { retryAfter = null, cause }: { retryAfter?: number | null; cause?: unknown } = {},
  ) {
    const reason = status ? `${status} ${code}` : code;
    super(`Sikio request failed: ${reason}`, { cause });
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

/** A source on a page as `lookup` returns it. */
export interface LookupSource {
  feed_url: string;
  title?: string;
  kind: string;
  /** The publisher's address of the source's picture. */
  icon_url?: string | null;
  /** A path for `picture`. */
  picture_url?: string | null;
  subscribed: boolean;
}

/**
 * An item as `lookup` returns it. `place` is null for an item the library lacks. `picture_url` is
 * a path for `picture`, `published` an ISO 8601 time and `duration` a number of seconds.
 */
export interface LookupItem {
  title: string;
  source?: string;
  picture_url?: string | null;
  published?: string | null;
  duration?: number | null;
  place: string | null;
}

export interface LookupResult {
  sources?: LookupSource[];
  item?: LookupItem | null;
}

/** Whether a lookup found nothing to add. Sikio also answers so for a page it could not read. */
export function isEmpty({ sources = [], item = null }: LookupResult): boolean {
  return sources.length === 0 && !item;
}

export interface MatchResult {
  feed_urls: string[];
  channel_ids: string[];
}

export type Client = ReturnType<typeof createClient>;
export type Lookup = Client["lookup"];
export type Match = Client["match"];

type Json = Record<string, unknown>;

/**
 * Returns the API of the instance at `instance`, an https address or http on the local machine.
 * `token`, when given, authorizes every request. `fetch` defaults to the global one.
 */
export function createClient(
  instance: string | undefined,
  { token, fetch = globalThis.fetch }: { token?: string; fetch?: typeof globalThis.fetch } = {},
) {
  const base = new URL("api/v1/", instanceBase(instance));

  // Sends a request and throws an ApiError for a failed connection or an error answer.
  async function send(method: string, url: URL, body?: unknown, accept = "application/json") {
    const headers: Record<string, string> = { accept };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        // A redirected POST arrives as a GET without its body.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (cause) {
      const timeout = cause instanceof Error && cause.name === "TimeoutError";
      throw new ApiError(0, timeout ? "timeout" : "unreachable", { cause });
    }

    if (!response.ok) {
      const json: unknown = await response.json().catch(() => null);
      const error = isJson(json) ? json.error : undefined;
      const code = typeof error === "string" ? error : "server_error";
      throw new ApiError(response.status, code, { retryAfter: retryAfter(response) });
    }
    return response;
  }

  // The answer's shape is Sikio's contract and is not checked beyond being a JSON object.
  async function request<T = Json>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; json: T }> {
    const response = await send(method, new URL(path, base), body);
    const json: unknown = await response.json().catch(() => null);
    if (!isJson(json)) throw new ApiError(response.status, "invalid_response");
    return { status: response.status, json: json as T };
  }

  return {
    async exchange(code: string, verifier: string, redirectUri: string): Promise<string> {
      const body = { code, code_verifier: verifier, redirect_uri: redirectUri };
      const { status, json } = await request("POST", "token", body);
      if (typeof json.token !== "string" || json.token === "") {
        throw new ApiError(status, "invalid_response");
      }
      return json.token;
    },

    /** Returns the sent `feed_urls` and `channel_ids` the account subscribes to. */
    async match(feedUrls: string[], channelIds: string[]): Promise<MatchResult> {
      const body = { feed_urls: feedUrls, channel_ids: channelIds };
      return (await request<MatchResult>("POST", "subscriptions/match", body)).json;
    },

    async lookup(url: string): Promise<LookupResult> {
      return (await request<LookupResult>("POST", "lookup", { url })).json;
    },

    // A new subscription returns 201, one the account had returns 200.
    async subscribe(feedUrl: string): Promise<{ subscription: unknown; created: boolean }> {
      const { status, json } = await request("POST", "subscriptions", { feed_url: feedUrl });
      return { subscription: json.subscription, created: status === 201 };
    },

    async add(url: string, at: string): Promise<unknown> {
      return (await request("POST", "items", { url, at })).json.item;
    },

    /**
     * Returns a picture by the path `lookup` names. The token goes only to this instance's
     * picture endpoint, so any other path throws an `invalid_response` ApiError unsent.
     */
    async picture(path: string): Promise<Blob> {
      const url = new URL(path, base);
      const pictures = new URL("pictures/", base);
      if (url.origin !== pictures.origin || !url.pathname.startsWith(pictures.pathname)) {
        throw new ApiError(0, "invalid_response");
      }
      return (await send("GET", url, undefined, "image/*")).blob();
    },
  };
}

/**
 * Returns the instance address with a trailing slash, so paths resolve below it, and without
 * query, fragment or credentials. Throws an `invalid_instance` ApiError for anything but https,
 * or http on the local machine.
 */
export function instanceBase(instance: string | undefined): URL {
  const url = URL.parse(instance ?? "");
  const local = url?.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
  const secure = url?.protocol === "https:" || local;
  if (!url || !secure) throw new ApiError(0, "invalid_instance");

  return new URL(url.pathname.replace(/\/?$/, "/"), url.origin);
}

/** Returns a stored instance's host and port, or an empty string for a missing or invalid one. */
export function instanceHost(instance: string | null | undefined): string {
  return URL.parse(instance ?? "")?.host ?? "";
}

/** Returns the host permission pattern for an instance base. A match pattern carries no port. */
export function hostPattern(base: URL): string {
  return `${base.protocol}//${base.hostname}/*`;
}

// `Retry-After` holds seconds or an HTTP date.
function retryAfter(response: Response): number | null {
  const value = response.headers.get("retry-after")?.trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value);

  // An HTTP date ends in GMT. Date.parse alone also reads "-5" as a year.
  const at = value.endsWith("GMT") ? Date.parse(value) : Number.NaN;
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

function isJson(value: unknown): value is Json {
  return typeof value === "object" && value !== null;
}
