import { randomUUID } from "node:crypto";
import { serveStatic } from "@hono/node-server/serve-static";
import { feedbackUseCases } from "@clickvox/core";
import pg from "pg";
import { z } from "zod";
import { httpApp } from "./http";
import { assertRowSecurityApplies, pgDatabase, postgresDirectory, postgresFeedbacks, postgresTraces } from "./postgres";
import { s3Client, s3Media } from "./s3";

const env = z
  .object({
    DATABASE_URL: z.string().min(1),
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().default("auto"),
    S3_BUCKET: z.string().min(1),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    /** Built files of the dashboard, relative to the working directory. */
    DASHBOARD_DIR: z.string().default("../dashboard/dist"),
  })
  .parse(process.env);

const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 5 });
// The database may close an idle connection: without a listener, that would stop the server.
pool.on("error", (error) => console.error("idle database connection lost:", error.message));
const database = pgDatabase(pool);
await assertRowSecurityApplies(database);

const s3 = s3Client({
  region: env.S3_REGION,
  ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT, forcePathStyle: true } : {}),
  credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
});
const useCases = feedbackUseCases({
  feedbacks: postgresFeedbacks(database),
  traces: postgresTraces(database),
  media: s3Media(s3, env.S3_BUCKET),
  clock: { now: () => new Date() },
  ids: { next: randomUUID },
});

/** The whole server, configured from the environment. `neon.ts` hands it to Neon; `main.ts` listens on a port. */
export default httpApp(useCases, postgresDirectory(database), {
  dashboard: serveStatic({ root: env.DASHBOARD_DIR, rewriteRequestPath: (path) => path.replace(/^\/dashboard/, "") }),
  mediaOrigin: env.S3_ENDPOINT ? new URL(env.S3_ENDPOINT).origin : `https://${env.S3_BUCKET}.s3.${env.S3_REGION}.amazonaws.com`,
});
