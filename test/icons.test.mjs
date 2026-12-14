// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { schemeSvg } from "../scripts/icons.mjs";

const SVG = `<svg>
  <style>
    .ink { fill: #000 }
    @media (prefers-color-scheme: dark) { .ink { fill: #fff } }
  </style>
</svg>`;

// resvg ignores media queries, so each scheme gets its colours without one.
test("the light scheme keeps the base rules only", () => {
  const svg = schemeSvg(SVG, "light");
  assert.match(svg, /\.ink \{ fill: #000 \}/);
  assert.doesNotMatch(svg, /@media|#fff/);
});

test("the dark scheme keeps the media query's rules only", () => {
  const svg = schemeSvg(SVG, "dark");
  assert.match(svg, /\.ink \{ fill: #fff \}/);
  assert.doesNotMatch(svg, /@media|#000/);
});

test("an SVG without the media query is refused", () => {
  assert.throws(() => schemeSvg("<svg><style>.ink { fill: #000 }</style></svg>", "dark"));
});
