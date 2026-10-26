// SPDX-License-Identifier: AGPL-3.0-or-later

// Writes dist/<browser>/ for each browser named on the command line, by default chrome and
// safari: a copy of extension/ with that browser's manifest.

import { cp, rm, writeFile } from "node:fs/promises";
import { browserManifest } from "./manifests.mjs";

const root = new URL("../", import.meta.url);
const named = process.argv.slice(2);

for (const browser of named.length > 0 ? named : ["chrome", "safari"]) {
  const manifest = await browserManifest(browser);
  const target = new URL(`dist/${browser}/`, root);
  await rm(target, { recursive: true, force: true });
  await cp(new URL("extension/", root), target, { recursive: true });
  await writeFile(new URL("manifest.json", target), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`dist/${browser}/`);
}
