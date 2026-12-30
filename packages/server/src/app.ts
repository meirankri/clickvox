import { randomUUID } from "node:crypto";
import { serveStatic } from "@hono/node-server/serve-static";
import { feedbackUseCases } from "@clickvox/core";
import pg from "pg";
import { z } from "zod";
import { accountUseCases } from "./accounts";
import { teamNotifier } from "./alerts";
import { httpApp } from "./http";
import { emailMessenger, telegramMessenger } from "./messengers";
import { assertRowSecurityApplies, pgDatabase, postgresDirectory, postgresFeedbacks, postgresTraces } from "./postgres";
import { postgresAccounts } from "./postgres-accounts";
import { s3Client, s3Media } from "./s3";

/** An empty variable counts as absent. */
const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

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
    /** Address people open, for the links in messages. */
    PUBLIC_URL: optional,
    /** Alerts and forgotten passwords. Each one is off without its settings. */
    TELEGRAM_BOT_TOKEN: optional,
    SMTP_URL: optional,
    MAIL_FROM: optional,
  })
  .refine((value) => !value.SMTP_URL || value.MAIL_FROM, "SMTP_URL needs MAIL_FROM")
  .refine((value) => value.PUBLIC_URL || !(value.SMTP_URL || value.TELEGRAM_BOT_TOKEN), "Sending messages needs PUBLIC_URL")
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
const publicUrl = env.PUBLIC_URL?.replace(/\/+$/, "") ?? "";
const messengers = {
  ...(env.TELEGRAM_BOT_TOKEN ? { telegram: telegramMessenger(env.TELEGRAM_BOT_TOKEN) } : {}),
  ...(env.SMTP_URL && env.MAIL_FROM ? { email: emailMessenger(env.SMTP_URL, env.MAIL_FROM) } : {}),
};
const accountStore = postgresAccounts(database);
const useCases = feedbackUseCases({
  feedbacks: postgresFeedbacks(database),
  traces: postgresTraces(database),
  media: s3Media(s3, env.S3_BUCKET),
  notifier: teamNotifier(accountStore, messengers, publicUrl),
  clock: { now: () => new Date() },
  ids: { next: randomUUID },
});

/** The whole server, configured from the environment. `neon.ts` hands it to Neon; `main.ts` listens on a port. */
export default httpApp(useCases, accountUseCases(accountStore, { messengers, publicUrl }), postgresDirectory(database), {
  dashboard: serveStatic({ root: env.DASHBOARD_DIR, rewriteRequestPath: (path) => path.replace(/^\/dashboard/, "") }),
  mediaOrigin: env.S3_ENDPOINT ? new URL(env.S3_ENDPOINT).origin : `https://${env.S3_BUCKET}.s3.${env.S3_REGION}.amazonaws.com`,
});
