// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { syncSubscriptions } from "../extension/sync.mjs";
import { fakeFetch } from "./fakes.mjs";

// The part of storage.local that the sync uses, over a plain object.
function fakeStorage(values) {
  return {
    values,
    get: async (keys) =>
      Object.fromEntries(keys.filter((k) => k in values).map((k) => [k, values[k]])),
    set: async (more) => Object.assign(values, more),
    remove: async (keys) => [].concat(keys).forEach((k) => delete values[k]),
  };
}

const connected = () => fakeStorage({ instance: "https://sikio.example.org/", token: "t" });

test("stores the account's subscriptions", async () => {
  const storage = connected();
  const list = [{ feed_url: "https://e.org/feed", channel_id: null }];
  const { fetch, requests } = fakeFetch({ body: { subscriptions: list } });

  await syncSubscriptions(storage, fetch);

  assert.deepEqual(storage.values.subscriptions, list);
  assert.equal(requests[0].url, "https://sikio.example.org/api/v1/subscriptions");
  assert.equal(requests[0].headers.authorization, "Bearer t");
});

test("without a token nothing is requested and the list is cleared", async () => {
  const storage = fakeStorage({ instance: "https://sikio.example.org/", subscriptions: [{}] });
  const { fetch, requests } = fakeFetch();

  await syncSubscriptions(storage, fetch);

  assert.equal(requests.length, 0);
  assert.equal(storage.values.subscriptions, undefined);
});

// Sikio answers 401 once the account disconnects the extension.
test("a disconnected token is forgotten with the list", async () => {
  const storage = connected();
  storage.values.subscriptions = [{}];

  const { fetch } = fakeFetch({ status: 401, body: { error: "invalid_token" } });
  await syncSubscriptions(storage, fetch);

  assert.deepEqual(storage.values, { instance: "https://sikio.example.org/" });
});

test("any other failure keeps the token and the last list", async () => {
  const storage = connected();
  storage.values.subscriptions = [{ feed_url: "https://e.org/feed" }];

  await syncSubscriptions(storage, fakeFetch(new TypeError("offline")).fetch);

  assert.equal(storage.values.token, "t");
  assert.deepEqual(storage.values.subscriptions, [{ feed_url: "https://e.org/feed" }]);
});

// A disconnect or another instance during the request makes its list stale.
test("a list for a token that changed during the request is not stored", async () => {
  const storage = connected();
  const fetch = async () => {
    delete storage.values.token;
    return new Response(JSON.stringify({ subscriptions: [{ feed_url: "https://e.org/feed" }] }));
  };

  await syncSubscriptions(storage, fetch);

  assert.equal(storage.values.subscriptions, undefined);
});
