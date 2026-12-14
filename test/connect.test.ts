// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "vitest";
import { ApiError } from "@/utils/api";
import { ConnectError, connect, dropRejectedToken } from "@/utils/connect";
import { challenge, verifier } from "@/utils/pkce";
import { fakeFetch, fakeStorage } from "./fakes";

const REDIRECT = `https://${"a".repeat(40)}.extensions.allizom.org/`;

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

// An identity API that records the URL it opens and returns `respond(url)`.
function fakeIdentity(respond: (url: URL) => string) {
  const opened: { url: URL; interactive: boolean }[] = [];
  return {
    opened,
    getRedirectURL: () => REDIRECT,
    launchWebAuthFlow: async ({ url, interactive }: { url: string; interactive: boolean }) => {
      opened.push({ url: new URL(url), interactive });
      return respond(new URL(url));
    },
  };
}

const answeredWith = (params: Record<string, string>) => (url: URL) =>
  `${REDIRECT}?${new URLSearchParams({ state: url.searchParams.get("state") ?? "", ...params })}`;

describe("connect", () => {
  test("opens Sikio's connect page with a challenge and exchanges the code", async () => {
    const identity = fakeIdentity(answeredWith({ code: "the code" }));
    const { fetch, sent } = fakeFetch({ body: { token: "the token" } });

    const token = await connect({
      instance: "https://sikio.example.org",
      identity,
      fetch,
      client: "Firefox on mac",
    });

    assert.equal(token, "the token");

    const { url, interactive } = identity.opened[0] ?? assert.fail("no window opened");
    assert.equal(interactive, true);
    assert.equal(url.origin + url.pathname, "https://sikio.example.org/extension/connect");
    assert.equal(url.searchParams.get("redirect_uri"), REDIRECT);
    assert.equal(url.searchParams.get("client"), "Firefox on mac");
    assert.match(url.searchParams.get("state") ?? "", /^[A-Za-z0-9_-]{22,}$/);

    const exchange = sent(0);
    const body = exchange.body as Record<string, string>;
    assert.equal(exchange.url, "https://sikio.example.org/api/v1/token");
    assert.equal(body.code, "the code");
    assert.equal(body.redirect_uri, REDIRECT);
    const codeChallenge = url.searchParams.get("code_challenge");
    assert.equal(await challenge(body.code_verifier ?? ""), codeChallenge);
  });

  test("an instance under a path keeps its path", async () => {
    const identity = fakeIdentity(answeredWith({ code: "c" }));
    const { fetch } = fakeFetch({ body: { token: "t" } });
    await connect({ instance: "https://e.org/sikio", identity, fetch });
    assert.equal(identity.opened[0]?.url.pathname, "/sikio/extension/connect");
  });

  // A redirect with another state belongs to another sign-in.
  test("a redirect with another state is refused before any exchange", async () => {
    const identity = fakeIdentity(() => `${REDIRECT}?state=forged&code=c`);
    const { fetch, requests } = fakeFetch();

    await assert.rejects(
      connect({ instance: "https://e.org", identity, fetch }),
      (e) => e instanceof ConnectError && e.code === "state_mismatch",
    );
    assert.equal(requests.length, 0);
  });

  test("a refusal from Sikio carries its error", async () => {
    for (const error of ["access_denied", "invalid_request"]) {
      const identity = fakeIdentity(answeredWith({ error }));
      await assert.rejects(
        connect({ instance: "https://e.org", identity, fetch: fakeFetch().fetch }),
        (e) => e instanceof ConnectError && e.code === error,
        error,
      );
    }
  });

  test("a redirect without a code is invalid", async () => {
    const identity = fakeIdentity(answeredWith({}));
    await assert.rejects(
      connect({ instance: "https://e.org", identity, fetch: fakeFetch().fetch }),
      (e) => e instanceof ConnectError && e.code === "invalid_response",
    );
  });

  // Firefox rejects launchWebAuthFlow when the person closes the window.
  test("a closed sign-in window is cancelled", async () => {
    const identity = fakeIdentity(() => {
      throw new Error("User cancelled or denied access.");
    });
    await assert.rejects(
      connect({ instance: "https://e.org", identity, fetch: fakeFetch().fetch }),
      (e) => e instanceof ConnectError && e.code === "cancelled",
    );
  });

  // Firefox for Android has no identity API.
  test("a browser without launchWebAuthFlow is unsupported", async () => {
    await assert.rejects(
      connect({ instance: "https://e.org", identity: undefined, fetch: fakeFetch().fetch }),
      (e) => e instanceof ConnectError && e.code === "unsupported",
    );
  });

  test("an instance that is no https address is refused before the window opens", async () => {
    const identity = fakeIdentity(answeredWith({ code: "c" }));
    await assert.rejects(
      connect({ instance: "http://e.org", identity, fetch: fakeFetch().fetch }),
      (e) => e instanceof ApiError && e.code === "invalid_instance",
    );
    assert.equal(identity.opened.length, 0);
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
