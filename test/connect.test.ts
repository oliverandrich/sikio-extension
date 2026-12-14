// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "vitest";
import { ApiError } from "@/utils/api";
import { ConnectError, connect, dropRejectedToken } from "@/utils/connect";
import { challenge, verifier } from "@/utils/pkce";
import { fakeFetch, fakeStorage } from "./fakes";

describe("pkce", () => {
  // RFC 7636 asks for 43 to 128 characters from the unreserved set.
  test("a verifier is 43 base64url characters and differs each time", () => {
    const first = verifier();
    assert.match(first, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(verifier(), first);
  });

  test("the challenge is the unpadded base64url SHA-256 of the verifier", async () => {
    const expected = createHash("sha256").update("a verifier").digest("base64url");
    assert.equal(await challenge("a verifier"), expected);
  });

  // RFC 7636, appendix B.
  test("the challenge matches the RFC example", async () => {
    assert.equal(
      await challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });
});

const INSTANCE = "https://sikio.example.org";
const REDIRECT = `${INSTANCE}/extension/connected`;
const TAB = 7;

type Listener = (...args: never[]) => void;

/**
 * A tabs API that records the URL it opens. Once the tab exists, `respond(url)` names the address
 * the tab reaches, or "closed" for a tab the person closes. Another tab reaches a forged redirect
 * first, and the tab passes Sikio's sign-in on its way.
 */
function fakeTabs(respond: (url: URL) => string) {
  const opened: URL[] = [];
  const removed: number[] = [];
  const updated = new Set<Listener>();
  const closed = new Set<Listener>();
  const event = (set: Set<Listener>) => ({
    addListener: (listener: Listener) => void set.add(listener),
    removeListener: (listener: Listener) => void set.delete(listener),
  });
  const emit = (set: Set<Listener>, ...args: unknown[]) => {
    for (const listener of [...set]) (listener as (...a: unknown[]) => void)(...args);
  };
  return {
    opened,
    removed,
    listeners: () => updated.size + closed.size,
    create: async ({ url }: { url: string }) => {
      opened.push(new URL(url));
      setTimeout(() => {
        const reached = respond(new URL(url));
        if (reached === "closed") return emit(closed, TAB);
        emit(updated, TAB + 1, { url: `${REDIRECT}#state=forged&code=c` });
        emit(updated, TAB, { url: `${INSTANCE}/login/` });
        emit(updated, TAB, { status: "complete" });
        emit(updated, TAB, { url: reached });
      });
      return { id: TAB };
    },
    remove: async (id: number) => void removed.push(id),
    onUpdated: event(updated),
    onRemoved: event(closed),
  };
}

const answeredWith = (params: Record<string, string>) => (url: URL) =>
  `${REDIRECT}#${new URLSearchParams({ state: url.searchParams.get("state") ?? "", ...params })}`;

describe("connect", () => {
  test("opens Sikio's connect page in a tab and exchanges the code", async () => {
    const tabs = fakeTabs(answeredWith({ code: "the code" }));
    const { fetch, sent } = fakeFetch({ body: { token: "the token" } });

    const token = await connect({ instance: INSTANCE, tabs, fetch, client: "Firefox on mac" });

    assert.equal(token, "the token");
    assert.deepEqual(tabs.removed, [TAB]);
    assert.equal(tabs.listeners(), 0);

    const url = tabs.opened[0] ?? assert.fail("no tab opened");
    assert.equal(url.origin + url.pathname, `${INSTANCE}/extension/connect`);
    assert.equal(url.searchParams.get("redirect_uri"), REDIRECT);
    assert.equal(url.searchParams.get("client"), "Firefox on mac");
    assert.match(url.searchParams.get("state") ?? "", /^[A-Za-z0-9_-]{22,}$/);

    const exchange = sent(0);
    const body = exchange.body as Record<string, string>;
    assert.equal(exchange.url, `${INSTANCE}/api/v1/token`);
    assert.equal(body.code, "the code");
    assert.equal(body.redirect_uri, REDIRECT);
    const codeChallenge = url.searchParams.get("code_challenge");
    assert.equal(await challenge(body.code_verifier ?? ""), codeChallenge);
  });

  test("an instance under a path keeps its path", async () => {
    const tabs = fakeTabs((url) =>
      `https://e.org/sikio/extension/connected#state=${url.searchParams.get("state")}&code=c`,
    );
    const { fetch } = fakeFetch({ body: { token: "t" } });
    await connect({ instance: "https://e.org/sikio", tabs, fetch });
    assert.equal(tabs.opened[0]?.pathname, "/sikio/extension/connect");
    const redirect = tabs.opened[0]?.searchParams.get("redirect_uri");
    assert.equal(redirect, "https://e.org/sikio/extension/connected");
  });

  // A redirect with another state belongs to another sign-in.
  test("a redirect with another state is refused before any exchange", async () => {
    const tabs = fakeTabs(() => `${REDIRECT}#state=forged&code=c`);
    const { fetch, requests } = fakeFetch();

    await assert.rejects(
      connect({ instance: INSTANCE, tabs, fetch }),
      (e) => e instanceof ConnectError && e.code === "state_mismatch",
    );
    assert.equal(requests.length, 0);
    assert.deepEqual(tabs.removed, [TAB]);
  });

  test("a refusal from Sikio carries its error", async () => {
    for (const error of ["access_denied", "invalid_request"]) {
      const tabs = fakeTabs(answeredWith({ error }));
      await assert.rejects(
        connect({ instance: INSTANCE, tabs, fetch: fakeFetch().fetch }),
        (e) => e instanceof ConnectError && e.code === error,
        error,
      );
    }
  });

  test("a redirect without a code is invalid", async () => {
    const tabs = fakeTabs(answeredWith({}));
    await assert.rejects(
      connect({ instance: INSTANCE, tabs, fetch: fakeFetch().fetch }),
      (e) => e instanceof ConnectError && e.code === "invalid_response",
    );
  });

  test("a closed tab is cancelled", async () => {
    const tabs = fakeTabs(() => "closed");
    await assert.rejects(
      connect({ instance: INSTANCE, tabs, fetch: fakeFetch().fetch }),
      (e) => e instanceof ConnectError && e.code === "cancelled",
    );
    assert.equal(tabs.listeners(), 0);
    assert.deepEqual(tabs.removed, []);
  });

  test("an instance that is no https address is refused before the tab opens", async () => {
    const tabs = fakeTabs(answeredWith({ code: "c" }));
    await assert.rejects(
      connect({ instance: "http://e.org", tabs, fetch: fakeFetch().fetch }),
      (e) => e instanceof ApiError && e.code === "invalid_instance",
    );
    assert.equal(tabs.opened.length, 0);
  });
});

// A 401 means the account disconnected the extension in Sikio.
describe("dropRejectedToken", () => {
  const rejected = new ApiError(401, "invalid_token");

  test("removes the token Sikio rejected", async () => {
    const storage = fakeStorage({ instance: "https://s.example.org/", token: "old" });
    await dropRejectedToken(storage, "old", rejected);
    assert.deepEqual(storage.values, { instance: "https://s.example.org/" });
  });

  test("keeps a token that replaced the rejected one", async () => {
    const storage = fakeStorage({ token: "new" });
    await dropRejectedToken(storage, "old", rejected);
    assert.deepEqual(storage.values, { token: "new" });
  });

  test("keeps the token after any other failure", async () => {
    const storage = fakeStorage({ token: "old" });
    await dropRejectedToken(storage, "old", new ApiError(429, "rate_limited"));
    assert.deepEqual(storage.values, { token: "old" });
  });

  test("a rejection without its class removes the token too", async () => {
    const storage = fakeStorage({ token: "old" });
    await dropRejectedToken(storage, "old", { code: "invalid_token" });
    assert.deepEqual(storage.values, {});
  });
});
