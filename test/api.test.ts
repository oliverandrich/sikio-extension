// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { ApiError, createClient, hostPattern, instanceBase, instanceHost } from "@/utils/api";
import { type FakeFetch, type FakeResponse, fakeFetch } from "./fakes";

// A null token sends no Authorization header.
const client = (fake: FakeFetch, token: string | null = "secret") =>
  createClient("https://sikio.example.org", { token: token ?? undefined, fetch: fake.fetch });

describe("requests", () => {
  test("a request sends the token and refuses redirects", async () => {
    const fake = fakeFetch({ body: { sources: [], item: null } });

    await client(fake).lookup("https://e.org/ep");
    const { signal, ...request } = fake.sent(0);
    assert.deepEqual(request, {
      url: "https://sikio.example.org/api/v1/lookup",
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: "Bearer secret",
        "content-type": "application/json",
      },
      body: { url: "https://e.org/ep" },
      // A redirected POST would arrive as a GET without its body.
      redirect: "error",
      credentials: undefined,
    });
    assert.ok(signal instanceof AbortSignal);
  });

  // Only the sources detected on a page go to Sikio, never the page itself.
  test("match posts feed URLs and channel ids and returns the subscribed ones", async () => {
    const answer = { feed_urls: ["https://e.org/feed"], channel_ids: [] };
    const fake = fakeFetch({ body: answer });

    assert.deepEqual(await client(fake).match(["https://e.org/feed"], ["UCx"]), answer);
    assert.equal(fake.sent(0).method, "POST");
    assert.equal(fake.sent(0).url, "https://sikio.example.org/api/v1/subscriptions/match");
    assert.deepEqual(fake.sent(0).body, {
      feed_urls: ["https://e.org/feed"],
      channel_ids: ["UCx"],
    });
  });

  test("lookup, subscribe and add post JSON", async () => {
    const lookup = { sources: [], item: null };
    const fake = fakeFetch(
      { body: lookup },
      { status: 201, body: { subscription: { feed_url: "https://e.org/feed" } } },
      { status: 200, body: { subscription: { feed_url: "https://e.org/feed" } } },
      { status: 201, body: { item: { title: "One", place: "queue" } } },
    );
    const api = client(fake);

    assert.deepEqual(await api.lookup("https://e.org/ep"), lookup);
    assert.deepEqual(await api.subscribe("https://e.org/feed"), {
      subscription: { feed_url: "https://e.org/feed" },
      created: true,
    });
    assert.equal((await api.subscribe("https://e.org/feed")).created, false);
    assert.deepEqual(await api.add("https://e.org/ep", "queue"), { title: "One", place: "queue" });

    assert.deepEqual(
      fake.requests.map((r) => [r.method, r.url.replace("https://sikio.example.org", ""), r.body]),
      [
        ["POST", "/api/v1/lookup", { url: "https://e.org/ep" }],
        ["POST", "/api/v1/subscriptions", { feed_url: "https://e.org/feed" }],
        ["POST", "/api/v1/subscriptions", { feed_url: "https://e.org/feed" }],
        ["POST", "/api/v1/items", { url: "https://e.org/ep", at: "queue" }],
      ],
    );
    assert.equal(fake.sent(0).headers["content-type"], "application/json");
  });

  test("exchange trades the code and verifier for a token without one", async () => {
    const fake = fakeFetch({ body: { token: "new" } });
    const api = client(fake, null);

    const redirect = "https://id.extensions.allizom.org/";
    assert.equal(await api.exchange("code", "verifier", redirect), "new");
    assert.equal(fake.sent(0).url, "https://sikio.example.org/api/v1/token");
    assert.equal(fake.sent(0).headers.authorization, undefined);
    assert.deepEqual(fake.sent(0).body, {
      code: "code",
      code_verifier: "verifier",
      redirect_uri: redirect,
    });
  });

  test("an instance under a path keeps its path", async () => {
    for (const instance of ["https://e.org/sikio", "https://e.org/sikio/"]) {
      const fake = fakeFetch({ body: { sources: [], item: null } });
      await createClient(instance, { token: "t", fetch: fake.fetch }).lookup("https://e.org/ep");
      assert.equal(fake.sent(0).url, "https://e.org/sikio/api/v1/lookup");
    }
  });
});

describe("picture", () => {
  test("fetches a picture lookup names with the token and returns its bytes", async () => {
    const fake = fakeFetch({ raw: "png", headers: { "content-type": "image/png" } });
    const blob = await client(fake).picture("/api/v1/pictures/abc");
    assert.equal(fake.sent(0).url, "https://sikio.example.org/api/v1/pictures/abc");
    assert.equal(fake.sent(0).headers.authorization, "Bearer secret");
    assert.equal(blob.type, "image/png");
    assert.equal(await blob.text(), "png");
  });

  test("an instance under a path reads the path lookup names", async () => {
    const fake = fakeFetch({ raw: "png" });
    const api = createClient("https://e.org/sikio", { token: "t", fetch: fake.fetch });
    await api.picture("/sikio/api/v1/pictures/abc");
    assert.equal(fake.sent(0).url, "https://e.org/sikio/api/v1/pictures/abc");
  });

  // The token goes to the instance's picture endpoint only, whatever lookup returned.
  test("a path elsewhere is refused before any request", async () => {
    for (const path of ["//evil.example/api/v1/pictures/x", "https://evil.example/x", "/api/v1/lookup"]) {
      const fake = fakeFetch();
      await assert.rejects(
        client(fake).picture(path),
        (e) => e instanceof ApiError && e.code === "invalid_response",
        path,
      );
      assert.equal(fake.requests.length, 0, path);
    }
  });

  test("a missing picture is not_found", async () => {
    const fake = fakeFetch({ status: 404, body: { error: "not_found" } });
    await assert.rejects(
      client(fake).picture("/api/v1/pictures/abc"),
      (e) => e instanceof ApiError && e.code === "not_found",
    );
  });
});

describe("instance address", () => {
  // The token travels in every request header.
  test("is https, or http on the local machine for development", () => {
    for (const instance of ["https://e.org", "http://localhost:4000", "http://127.0.0.1:4000"]) {
      assert.doesNotThrow(() => createClient(instance, { token: "t" }), instance);
    }
  });

  test("anything else is invalid", () => {
    for (const instance of ["http://e.org", "http://[::1]:4000", "ftp://e.org", "e.org", ""]) {
      assert.throws(
        () => createClient(instance, { token: "t" }),
        (e) => e instanceof ApiError && e.code === "invalid_instance",
        instance,
      );
    }
  });
});

// The popup and the options page name the instance by its host.
test("instanceHost names a stored instance's host, or nothing", () => {
  assert.equal(instanceHost("https://sikio.example.org:8443/sikio/"), "sikio.example.org:8443");
  assert.equal(instanceHost("sikio.example.org"), "");
  assert.equal(instanceHost(null), "");
});

describe("instanceBase", () => {
  test("keeps the path with a trailing slash and drops query, fragment and credentials", () => {
    for (const [instance, base] of [
      ["https://e.org", "https://e.org/"],
      ["https://e.org/sikio", "https://e.org/sikio/"],
      ["https://e.org/sikio/?x=1#top", "https://e.org/sikio/"],
      ["https://user:pass@e.org/sikio?x=1", "https://e.org/sikio/"],
    ]) {
      assert.equal(instanceBase(instance).href, base, instance);
    }
  });
});

// A match pattern for host permissions carries no port.
test("hostPattern names the instance host without its port", () => {
  assert.equal(hostPattern(instanceBase("http://localhost:4000/sikio")), "http://localhost/*");
  assert.equal(hostPattern(instanceBase("https://e.org")), "https://e.org/*");
});

describe("errors", () => {
  const failure = async (response: FakeResponse | Error): Promise<ApiError> => {
    const error = await client(fakeFetch(response))
      .lookup("https://e.org/ep")
      .catch((e) => e);
    assert.ok(error instanceof ApiError, String(error));
    return error;
  };

  test("an error answer carries its status and code", async () => {
    const error = await failure({ status: 401, body: { error: "invalid_token" } });
    assert.equal(error.status, 401);
    assert.equal(error.code, "invalid_token");
  });

  test("a 429 carries Retry-After in seconds, given as seconds or an HTTP date", async () => {
    const retry = async (value: string) => {
      const headers = { "retry-after": value };
      const error = await failure({ status: 429, body: { error: "rate_limited" }, headers });
      assert.equal(error.code, "rate_limited");
      return error.retryAfter;
    };

    assert.equal(await retry("17"), 17);
    const seconds = await retry(new Date(Date.now() + 60_000).toUTCString());
    assert.ok(seconds !== null && seconds > 55 && seconds <= 60, String(seconds));
    assert.equal(await retry("17s"), null);
    assert.equal(await retry("-5"), null);
  });

  test("an error response without a JSON error is a server error", async () => {
    const error = await failure({ status: 502, raw: "<html>Bad Gateway</html>" });
    assert.equal(error.status, 502);
    assert.equal(error.code, "server_error");
  });

  // A captive portal or a proxy page may answer 200 with HTML.
  test("a success response without JSON is invalid", async () => {
    const error = await failure({ status: 200, raw: "<html>Login</html>" });
    assert.equal(error.code, "invalid_response");
  });

  test("a token response without a token is invalid", async () => {
    const error = await client(fakeFetch({ body: {} }), null)
      .exchange("c", "v", "https://r/")
      .catch((e) => e);
    assert.equal(error.code, "invalid_response");
  });

  test("a failed connection is unreachable and keeps its cause", async () => {
    const cause = new TypeError("NetworkError when attempting to fetch resource.");
    const error = await failure(cause);
    assert.equal(error.status, 0);
    assert.equal(error.code, "unreachable");
    assert.equal(error.cause, cause);
  });

  test("a request past its timeout is timeout", async () => {
    const error = await failure(new DOMException("The operation timed out.", "TimeoutError"));
    assert.equal(error.code, "timeout");
  });
});
