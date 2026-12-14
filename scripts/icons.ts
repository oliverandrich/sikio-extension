// SPDX-License-Identifier: AGPL-3.0-or-later

// Renders public/icons/<name>.svg into public/icons/<scheme>/<name>-<size>.png. Chrome shows only
// PNG toolbar icons, and a PNG cannot follow the colour scheme.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { TOOLBAR_SIZES } from "../src/utils/toolbar.ts";

const NAMES = ["sikio", "sikio-off", "sikio-in"];
const MEDIA = /^\s*@media \(prefers-color-scheme: dark\) \{ (.*) \}\n/m;

/** Returns `svg` with the colours of `scheme`, `light` or `dark`, and no media query. */
export function schemeSvg(svg: string, scheme: "light" | "dark"): string {
  const media = svg.match(MEDIA);
  if (!media) throw new Error("the SVG has no prefers-color-scheme media query");

  const light = svg.replace(media[0], "");
  if (scheme === "light") return light;
  return light.replace(/(<style>\n)[\s\S]*?(\s*<\/style>)/, `$1    ${media[1]}$2`);
}

if (import.meta.main) {
  const icons = new URL("../public/icons/", import.meta.url);
  for (const scheme of ["light", "dark"] as const) {
    mkdirSync(new URL(`${scheme}/`, icons), { recursive: true });
    for (const name of NAMES) {
      const svg = schemeSvg(readFileSync(new URL(`${name}.svg`, icons), "utf8"), scheme);
      for (const size of TOOLBAR_SIZES) {
        const png = new URL(`${scheme}/${name}-${size}.png`, icons).pathname;
        const args = ["--resources-dir", icons.pathname, "-w", `${size}`, "-h", `${size}`, "-", png];
        execFileSync("resvg", args, { input: svg });
        console.log(png);
      }
    }
  }
}
