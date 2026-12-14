// SPDX-License-Identifier: AGPL-3.0-or-later

// Connects the extension to an account. See "Browser extensions" in Sikio's
// docs/authentication.md.

import { createClient, instanceBase } from "./api";
import { hasCode } from "./errors";
import { challenge, verifier } from "./pkce";
import type { StorageArea } from "./storage-area";

/**
 * A connection that did not complete. `code` is `access_denied` or `invalid_request` from Sikio,
 * `state_mismatch`, `invalid_response` for a redirect without a code, or `cancelled` for a closed
 * tab.
 */
export class ConnectError extends Error {
  code: string;

  constructor(code: string, { cause }: { cause?: unknown } = {}) {
    super(`Connecting to Sikio failed: ${code}`, { cause });
    this.name = "ConnectError";
    this.code = code;
  }
}

interface TabEvent<Args extends unknown[]> {
  addListener(listener: (...args: Args) => void): void;
  removeListener(listener: (...args: Args) => void): void;
}

/** The part of `browser.tabs` that connecting uses. */
export interface Tabs {
  create(properties: { url: string }): Promise<{ id?: number }>;
  remove(tabId: number): Promise<void>;
  onUpdated: TabEvent<[tabId: number, change: { url?: string }]>;
  onRemoved: TabEvent<[tabId: number]>;
}

/**
 * Opens Sikio's connect page in a tab and returns the token for the account that confirms.
 * Sikio then sends the tab to `/extension/connected` with the code in the fragment; the tab's
 * address is readable through the host permission for Sikio. `client` names the extension in
 * the account's settings. An API failure during the exchange throws an `ApiError`.
 */
export async function connect({
  instance,
  tabs,
  fetch,
  client = "Sikio extension",
}: {
  instance: string;
  tabs: Tabs;
  fetch?: typeof globalThis.fetch;
  client?: string;
}): Promise<string> {
  const base = instanceBase(instance);
  const redirectUri = new URL("extension/connected", base).href;
  const codeVerifier = verifier();
  const state = verifier(16);

  const page = new URL("extension/connect", base);
  page.search = new URLSearchParams({
    redirect_uri: redirectUri,
    state,
    code_challenge: await challenge(codeVerifier),
    client,
  }).toString();

  const { id } = await tabs.create({ url: page.href });
  if (id === undefined) throw new ConnectError("cancelled");
  const redirect = await reached(tabs, id, redirectUri);
  await tabs.remove(id).catch(() => {});

  const params = new URLSearchParams(redirect.hash.slice(1));
  if (params.get("state") !== state) throw new ConnectError("state_mismatch");
  const error = params.get("error");
  if (error !== null) throw new ConnectError(error);
  const code = params.get("code");
  if (!code) throw new ConnectError("invalid_response");

  return createClient(instance, { fetch }).exchange(code, codeVerifier, redirectUri);
}

/** Resolves with the address once tab `tabId` reaches `target`, and rejects if it closes first. */
function reached(tabs: Tabs, tabId: number, target: string): Promise<URL> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      tabs.onUpdated.removeListener(updated);
      tabs.onRemoved.removeListener(removed);
    };
    const updated = (id: number, { url }: { url?: string }) => {
      if (id !== tabId || !url) return;
      const address = new URL(url);
      if (address.origin + address.pathname !== target) return;
      stop();
      resolve(address);
    };
    const removed = (id: number) => {
      if (id !== tabId) return;
      stop();
      reject(new ConnectError("cancelled"));
    };
    tabs.onUpdated.addListener(updated);
    tabs.onRemoved.addListener(removed);
  });
}

/**
 * Removes `token` from `storage`, the extension's storage.local, when `error` is Sikio's 401 for
 * it, since the account disconnected the extension. A token that replaced it in the meantime
 * stays.
 */
export async function dropRejectedToken(
  storage: StorageArea,
  token: string,
  error: unknown,
): Promise<void> {
  if (!hasCode(error) || error.code !== "invalid_token") return;
  const current = await storage.get("token");
  if (current.token === token) await storage.remove("token");
}
