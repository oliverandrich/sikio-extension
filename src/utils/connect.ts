// SPDX-License-Identifier: AGPL-3.0-or-later

// Connects the extension to an account. See "Browser extensions" in Sikio's
// docs/authentication.md.

import { createClient, instanceBase } from "./api";
import { type CodedError, tokenRejected } from "./errors";
import { challenge, verifier } from "./pkce";
import type { StorageArea } from "./storage-area";

/**
 * A connection that did not complete. `code` is `access_denied` or `invalid_request` from Sikio,
 * `invalid_response` for a redirect without a code, or `cancelled` for a closed tab.
 */
export class ConnectError extends Error {
  code: string;

  constructor(code: string, { cause }: { cause?: unknown } = {}) {
    super(`Connecting to Sikio failed: ${code}`, { cause });
    this.name = "ConnectError";
    this.code = code;
  }
}

/** A sign-in in Sikio's connect page. It is plain data, so storage keeps it. */
export interface SignIn {
  instance: string;
  client: string;
  redirectUri: string;
  state: string;
  codeVerifier: string;
}

/** `previous` is the address of another Sikio that the new connection replaced. */
export type ConnectResult = { previous: string | null } | { error: CodedError };

/**
 * Opens Sikio's connect page in a tab and returns the sign-in with the tab's id. Sikio later sends
 * the tab to `/extension/connected` with the code in the fragment; the tab's address is readable
 * through the host permission for Sikio. `client` names the extension in the account's settings.
 */
export async function openSignIn({
  instance,
  tabs,
  client,
}: {
  instance: string;
  tabs: { create(properties: { url: string }): Promise<{ id?: number }> };
  client: string;
}): Promise<{ signIn: SignIn; tabId: number }> {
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
  return { signIn: { instance: base.href, client, redirectUri, state, codeVerifier }, tabId: id };
}

const fragment = (url: string) => new URLSearchParams(new URL(url).hash.slice(1));

/** Whether `url` is Sikio's answer to this sign-in, which its random `state` proves. */
export function isRedirect({ redirectUri, state }: SignIn, url: string): boolean {
  const { origin, pathname } = new URL(url);
  return origin + pathname === redirectUri && fragment(url).get("state") === state;
}

/**
 * Returns the token for the account that confirmed, from the redirect's address `url`,
 * which isRedirect() accepted. An API failure during the exchange throws an `ApiError`.
 */
export async function exchangeRedirect(
  { instance, redirectUri, codeVerifier }: SignIn,
  url: string,
  fetch?: typeof globalThis.fetch,
): Promise<string> {
  const params = fragment(url);
  const error = params.get("error");
  if (error !== null) throw new ConnectError(error);
  const code = params.get("code");
  if (!code) throw new ConnectError("invalid_response");

  return createClient(instance, { fetch }).exchange(code, codeVerifier, redirectUri);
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
  if (!tokenRejected(error)) return;
  const current = await storage.get("token");
  if (current.token === token) await storage.remove("token");
}
