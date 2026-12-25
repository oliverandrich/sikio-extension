// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "vitest";
import { ApiError } from "@/utils/api";
import {
  ConnectError,
  dropRejectedToken,
  exchangeRedirect,
  isRedirect,
  openSignIn,
} from "@/utils/connect";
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

/** A `tabs.create` that records the address it opens. */
function fakeTabs(id: number | undefined = TAB) {
  const opened: URL[] = [];
  const create = async ({ url }: { url: string }) => {
    opened.push(new URL(url));
    return { id };
  };
  return { opened, create };
}

const signIn = (instance = INSTANCE) =>
  openSignIn({ instance, tabs: fakeTabs(), client: "Firefox on mac" }).then((s) => s.signIn);

describe("connecting", () => {
  test("opens Sikio's connect page in a tab and exchanges the code", async () => {
    const tabs = fakeTabs();
    const { signIn: pending, tabId } = await openSignIn({
      instance: INSTANCE,
      tabs,
      client: "Firefox on mac",
    });

    const url = tabs.opened[0] ?? assert.fail("no tab opened");
    assert.equal(url.origin + url.pathname, `${INSTANCE}/extension/connect`);
    assert.equal(url.searchParams.get("redirect_uri"), REDIRECT);
    assert.equal(url.searchParams.get("client"), "Firefox on mac");
    assert.match(url.searchParams.get("state") ?? "", /^[A-Za-z0-9_-]{22,}$/);
    assert.equal(tabId, TAB);

    const { fetch, sent } = fakeFetch({ body: { token: "the token" } });
    const redirect = `${REDIRECT}#state=${url.searchParams.get("state")}&code=the+code`;
    assert.equal(await exchangeRedirect(pending, redirect, fetch), "the token");

    const exchange = sent(0);
    const body = exchange.body as Record<string, string>;
    assert.equal(exchange.url, `${INSTANCE}/api/v1/token`);
    assert.equal(body.code, "the code");
    assert.equal(body.redirect_uri, REDIRECT);
    const codeChallenge = url.searchParams.get("code_challenge");
    assert.equal(await challenge(body.code_verifier ?? ""), codeChallenge);
  });

  test("an instance under a path keeps its path", async () => {
    const tabs = fakeTabs();
    const { signIn: pending } = await openSignIn({
      instance: "https://e.org/sikio",
      tabs,
      client: "C",
    });
    assert.equal(tabs.opened[0]?.pathname, "/sikio/extension/connect");
    assert.equal(pending.redirectUri, "https://e.org/sikio/extension/connected");
  });

  // A redirect with another state belongs to another sign-in.
  test("only the redirect address with the sign-in's state is its answer", async () => {
    const pending = await signIn();
    assert.ok(isRedirect(pending, `${REDIRECT}#state=${pending.state}&code=c`));
    assert.ok(!isRedirect(pending, `${REDIRECT}#state=forged&code=c`));
    assert.ok(!isRedirect(pending, REDIRECT));
    assert.ok(!isRedirect(pending, `${INSTANCE}/login/#state=${pending.state}`));
  });

  test("a refusal from Sikio carries its error, and a missing code is invalid", async () => {
    const pending = await signIn();
    const cases = [
      ["&error=access_denied", "access_denied"],
      ["&error=invalid_request", "invalid_request"],
      ["", "invalid_response"],
    ];
    for (const [params, code] of cases) {
      await assert.rejects(
        exchangeRedirect(pending, `${REDIRECT}#state=${pending.state}${params}`, fakeFetch().fetch),
        (e) => e instanceof ConnectError && e.code === code,
        code,
      );
    }
  });

  test("an instance that is no https address is refused before the tab opens", async () => {
    const tabs = fakeTabs();
    await assert.rejects(
      openSignIn({ instance: "http://e.org", tabs, client: "C" }),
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
