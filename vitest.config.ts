// SPDX-License-Identifier: AGPL-3.0-or-later

import { defineConfig } from "vitest/config";
import { WxtVitest } from "wxt/testing/vitest-plugin";

// WxtVitest replaces `browser` with an in-memory fake and applies wxt.config.ts.
export default defineConfig({
  plugins: [WxtVitest()],
  test: { include: ["test/**/*.test.ts"], setupFiles: ["test/setup.ts"] },
});
