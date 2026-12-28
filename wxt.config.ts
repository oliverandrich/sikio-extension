// SPDX-License-Identifier: AGPL-3.0-or-later

import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";
import { manifest } from "./src/manifest";

export default defineConfig({
  srcDir: "src",
  // Safari's file dialog hides WXT's default folder, .output.
  outDir: "dist",
  // Modules import what they use, so every name has a visible source.
  imports: false,
  // WXT builds MV2 for Firefox by default. The extension uses MV3 everywhere.
  manifestVersion: 3,
  manifest: ({ browser }) => manifest(browser),
  vite: () => ({ plugins: [tailwindcss()] }),
  zip: {
    // The sources archive goes to Firefox's review. WXT skips dotfiles but reads no .gitignore,
    // so local files that git ignores stay out by name.
    excludeSources: ["mise.local.toml", "dist/**", "web-ext-artifacts/**", "safari/**", "store/**"],
  },
});
