import { randomUUID } from "node:crypto";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { feedbackUseCases } from "@clickvox/core";
import pg from "pg";
import { z } from "zod";
import { httpApp } from "./http";
import { assertRowSecurityApplies, pgDatabase, postgresDirectory, postgresFeedbacks, postgresTraces } from "./postgres";
import { s3Client, s3Media } from "./s3";

const env = z
  .object({
    PORT: z.coerce.number().int().default(4400),
    /** Address to listen on. Every interface by default, as hosts expect. */
    HOST: z.string().optional(),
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

const database = pgDatabase(new pg.Pool({ connectionString: env.DATABASE_URL }));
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

const app = httpApp(useCases, postgresDirectory(database), {
  dashboard: serveStatic({ root: env.DASHBOARD_DIR, rewriteRequestPath: (path) => path.replace(/^\/dashboard/, "") }),
  mediaOrigin: env.S3_ENDPOINT ? new URL(env.S3_ENDPOINT).origin : `https://${env.S3_BUCKET}.s3.${env.S3_REGION}.amazonaws.com`,
});
serve({ fetch: app.fetch, port: env.PORT, ...(env.HOST ? { hostname: env.HOST } : {}) }, ({ port }) => {
  console.log(`clickvox listening on ${port}`);
});
