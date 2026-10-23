// SPDX-License-Identifier: AGPL-3.0-or-later

import { createClient } from "./api.mjs";

/**
 * Stores the account's subscriptions from `GET /api/v1/subscriptions` in `storage`, the
 * extension's storage.local. Without a token the list is cleared. A 401 removes the token,
 * since the account disconnected the extension. Other failures keep the last list. A list for a
 * token that changed during the request is dropped, since it belongs to the old connection.
 */
export async function syncSubscriptions(storage, fetch = globalThis.fetch) {
  const { instance, token } = await storage.get(["instance", "token"]);
  if (!token) {
    await storage.remove("subscriptions");
    return;
  }

  try {
    const subscriptions = await createClient(instance, { token, fetch }).subscriptions();
    const current = await storage.get(["instance", "token"]);
    if (current.token !== token || current.instance !== instance) return;
    await storage.set({ subscriptions });
  } catch (error) {
    if (error.code === "invalid_token") await storage.remove(["token", "subscriptions"]);
  }
}
