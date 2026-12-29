import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**"] },
  ...tseslint.configs.strict,
  { rules: { "@typescript-eslint/no-explicit-any": "error" } },
  {
    // The domain knows nobody.
    files: ["packages/core/src/domain/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: ["../application/*", "node:*", "@clickvox/*"] }] },
  },
  {
    // Use cases only know the domain and their ports.
    files: ["packages/core/src/application/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: ["node:*", "@clickvox/*"] }] },
  },
);
