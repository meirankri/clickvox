import { fileURLToPath } from "node:url";

/** Entry point for Neon Functions: the bucket's access comes under AWS names, the dashboard ships next to this file. */
Object.assign(process.env, {
  S3_ENDPOINT: process.env["AWS_ENDPOINT_URL_S3"],
  S3_REGION: process.env["AWS_REGION"],
  S3_ACCESS_KEY_ID: process.env["AWS_ACCESS_KEY_ID"],
  S3_SECRET_ACCESS_KEY: process.env["AWS_SECRET_ACCESS_KEY"],
  DASHBOARD_DIR: fileURLToPath(new URL("./dashboard", import.meta.url)),
});

export default (await import("./app")).default;
