// SPDX-License-Identifier: AGPL-3.0-or-later

import { defineConfig } from "wxt";
import { manifest } from "./src/manifest";

export default defineConfig({
  srcDir: "src",
  // Modules import what they use, so every name has a visible source.
  imports: false,
  // WXT builds MV2 for Firefox by default. The extension uses MV3 everywhere.
  manifestVersion: 3,
  manifest: ({ browser }) => manifest(browser),
});
