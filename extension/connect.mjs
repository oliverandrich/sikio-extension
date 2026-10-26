// SPDX-License-Identifier: AGPL-3.0-or-later

// Connects the extension to an account. See "Browser extensions" in Sikio's
// docs/authentication.md.

import { createClient, instanceBase } from "./api.mjs";
import { challenge, verifier } from "./pkce.mjs";

/**
 * A connection that did not complete. `code` is `access_denied` or `invalid_request` from Sikio,
 * `state_mismatch`, `invalid_response` for a redirect without a code, `cancelled` for a closed
 * sign-in window, or `unsupported` for a browser without `identity.launchWebAuthFlow`.
 */
export class ConnectError extends Error {
  constructor(code, { cause } = {}) {
    super(`Connecting to Sikio failed: ${code}`, { cause });
    this.name = "ConnectError";
    this.code = code;
  }
}

/**
 * Opens Sikio's connect page through `identity.launchWebAuthFlow` and returns the token for the
 * account that confirms. `client` names the extension in the account's settings. An API failure
 * during the exchange throws an `ApiError`.
 */
export async function connect({ instance, identity, fetch, client = "Sikio extension" }) {
  // Firefox for Android has no identity API.
  if (!identity?.launchWebAuthFlow) throw new ConnectError("unsupported");

  const base = instanceBase(instance);
  const redirectUri = identity.getRedirectURL();
  const codeVerifier = verifier();
  const state = verifier(16);

  const page = new URL("extension/connect", base);
  page.search = new URLSearchParams({
    redirect_uri: redirectUri,
    state,
    code_challenge: await challenge(codeVerifier),
    client,
  });

  let redirect;
  try {
    redirect = new URL(await identity.launchWebAuthFlow({ url: page.href, interactive: true }));
  } catch (cause) {
    throw new ConnectError("cancelled", { cause });
  }

  const params = redirect.searchParams;
  if (params.get("state") !== state) throw new ConnectError("state_mismatch");
  if (params.has("error")) throw new ConnectError(params.get("error"));
  if (!params.get("code")) throw new ConnectError("invalid_response");

  return createClient(instance, { fetch }).exchange(params.get("code"), codeVerifier, redirectUri);
}

/**
 * Removes `token` from `storage`, the extension's storage.local, when `error` is Sikio's 401 for
 * it, since the account disconnected the extension. A token that replaced it in the meantime
 * stays.
 */
export async function dropRejectedToken(storage, token, error) {
  if (error?.code !== "invalid_token") return;
  const current = await storage.get("token");
  if (current.token === token) await storage.remove("token");
}
