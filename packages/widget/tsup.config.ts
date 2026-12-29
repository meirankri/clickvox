import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.tsx"],
  format: "esm",
  platform: "browser",
  target: "es2022",
  dts: { resolve: [/^@clickvox\//] },
  noExternal: [/^@clickvox\//, "preact"],
  minify: true,
  clean: true,
});
