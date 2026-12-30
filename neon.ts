import { defineConfig } from "@neon/config/v1";

/** Hosts the whole tool on Neon: database, private bucket and server. Run `pnpm -r build` first. */
export default defineConfig({
  buckets: { clickvox: { access: "private" } },
  functions: {
    clickvox: {
      name: "Clickvox",
      source: "./packages/server/dist/neon",
      bundler: "none",
      env: {
        // The "clickvox_app" role: Neon would otherwise hand over the owner of the tables.
        DATABASE_URL: { value: process.env["CLICKVOX_DATABASE_URL"], required: true },
        S3_BUCKET: "clickvox",
        PUBLIC_URL: { value: process.env["CLICKVOX_PUBLIC_URL"], required: false },
        TELEGRAM_BOT_TOKEN: { value: process.env["CLICKVOX_TELEGRAM_BOT_TOKEN"], required: false },
        SMTP_URL: { value: process.env["CLICKVOX_SMTP_URL"], required: false },
        MAIL_FROM: { value: process.env["CLICKVOX_MAIL_FROM"], required: false },
      },
    },
  },
});
