import { cp } from "node:fs/promises";
import { defineConfig } from "tsup";

/** A folder that runs on its own, for Neon Functions: the server in one file, and the dashboard. */
export default defineConfig({
  entry: { index: "src/neon.ts" },
  outDir: "dist/neon",
  format: "esm",
  outExtension: () => ({ js: ".mjs" }),
  platform: "node",
  target: "node22",
  noExternal: [/.*/],
  splitting: false,
  clean: true,
  // CommonJS dependencies call require(), which ES modules do not have.
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  onSuccess: () => cp("../dashboard/dist", "dist/neon/dashboard", { recursive: true }),
});
