// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "vitest";
import { ApiError } from "@/utils/api";
import { ConnectError } from "@/utils/connect";
import { clientLabel, errorMessage } from "@/utils/messages";

test("the client label names the browser and the platform", () => {
  assert.equal(clientLabel({ name: "Firefox" }, { os: "mac" }), "Firefox on macOS");
  assert.equal(clientLabel(undefined, { os: "linux" }), "Browser on Linux");
  assert.equal(clientLabel(undefined, undefined), "Browser");
  assert.equal(clientLabel(undefined, { os: "mac" }, "safari"), "Safari on macOS");
  assert.equal(clientLabel(undefined, { os: "ios" }, "safari"), "Safari on iOS");
  assert.equal(clientLabel(undefined, { os: "mac" }, "chrome"), "Browser on macOS");
});

test("every known failure has its own message", () => {
  const errors = [
    new ApiError(0, "invalid_instance"),
    new ApiError(0, "unreachable"),
    new ApiError(0, "timeout"),
    new ApiError(401, "invalid_token"),
    new ApiError(403, "platform_off"),
    new ApiError(404, "not_found"),
    new ApiError(429, "rate_limited", { retryAfter: 30 }),
    new ApiError(400, "invalid_grant"),
    new ConnectError("access_denied"),
    new ConnectError("invalid_request"),
    new ConnectError("cancelled"),
    new ConnectError("state_mismatch"),
  ];
  const messages = errors.map(errorMessage);

  assert.equal(new Set(messages).size, errors.length);
  assert.ok(messages.every((m) => m && !m.includes("undefined")));
});

test("a rate limit names the wait", () => {
  assert.match(errorMessage(new ApiError(429, "rate_limited", { retryAfter: 30 })), /30 seconds/);
});

test("anything else has a general message", () => {
  const general = errorMessage(new Error("boom"));
  assert.equal(errorMessage(new ApiError(500, "server_error")), general);
  assert.equal(errorMessage(new ConnectError("invalid_response")), general);
});

// An error sent between extension contexts arrives as a plain object.
test("an error without its class keeps its message", () => {
  assert.equal(
    errorMessage({ code: "invalid_token" }),
    errorMessage(new ApiError(401, "invalid_token")),
  );
  assert.match(errorMessage({ code: "rate_limited", retryAfter: 30 }), /30 seconds/);
});
