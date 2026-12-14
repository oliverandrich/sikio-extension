// SPDX-License-Identifier: AGPL-3.0-or-later

import type { StorageArea } from "@/utils/storage-area";

/** A response for `fakeFetch`. A `raw` body is sent as text, any other is JSON-encoded. */
export interface FakeResponse {
  status?: number;
  body?: unknown;
  raw?: BodyInit;
  headers?: Record<string, string>;
}

export interface SentRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  redirect: RequestRedirect | undefined;
  credentials: RequestCredentials | undefined;
  signal: AbortSignal | null | undefined;
}

export type FakeFetch = ReturnType<typeof fakeFetch>;

/**
 * Returns a fetch that records each request and returns the next of `responses`, or an empty
 * JSON object once they run out. An Error among them is thrown.
 */
export function fakeFetch(...responses: (FakeResponse | Error)[]) {
  const requests: SentRequest[] = [];

  const fetch = async (url: string | URL | Request, init: RequestInit = {}) => {
    requests.push({
      url: String(url),
      method: init.method ?? "GET",
      headers: (init.headers ?? {}) as Record<string, string>,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      redirect: init.redirect,
      credentials: init.credentials,
      signal: init.signal,
    });
    const next = responses.shift() ?? {};
    if (next instanceof Error) throw next;
    const { status = 200, body = {}, raw, headers = {} } = next;
    return new Response(raw ?? JSON.stringify(body), { status, headers });
  };

  /** Returns request `index`, failing the test when there is none. */
  const sent = (index = 0): SentRequest => {
    const request = requests[index];
    if (!request) throw new Error(`no request ${index} among ${requests.length}`);
    return request;
  };

  return { fetch: fetch as typeof globalThis.fetch, requests, sent };
}

/** Returns a storage area over `values`. `get` and `remove` take a key or an array of keys. */
export function fakeStorage(values: Record<string, unknown> = {}) {
  const keys = (k: string | string[]) => (Array.isArray(k) ? k : [k]);
  return {
    values,
    get: async (k: string | string[]) =>
      Object.fromEntries(keys(k).filter((key) => key in values).map((key) => [key, values[key]])),
    set: async (more: Record<string, unknown>) => {
      Object.assign(values, more);
    },
    remove: async (k: string | string[]) => {
      for (const key of keys(k)) delete values[key];
    },
  } satisfies StorageArea & { values: Record<string, unknown> };
}

/** Returns the paths of a manifest icon, which is one path or a map from size to path. */
export const iconPaths = (icon: string | { [size: number]: string }): string[] =>
  typeof icon === "string" ? [icon] : Object.values(icon);
