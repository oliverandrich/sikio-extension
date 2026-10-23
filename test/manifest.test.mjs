// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import manifest from "../extension/manifest.json" with { type: "json" };

// Firefox needs a fixed id for identity.launchWebAuthFlow. Sikio accepts only the redirect URI
// derived from it.
test("the manifest is MV3 with a fixed Firefox id", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.browser_specific_settings.gecko.id, /@/);
});
