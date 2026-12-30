import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { feedbackUseCases } from "@clickvox/core";
import { generateProjectKeys, signReporter } from "@clickvox/token";
import { expect } from "vitest";
import { z } from "zod";
import { hashSecret, newSecret } from "../src/access";
import { accountUseCases } from "../src/accounts";
import { teamNotifier } from "../src/alerts";
import { httpApp } from "../src/http";
import type { Message, Messenger, Messengers } from "../src/messengers";
import { postgresDirectory, postgresFeedbacks, postgresTraces, type Database } from "../src/postgres";
import { postgresAccounts } from "../src/postgres-accounts";
import { hashPassword } from "../src/passwords";
import { s3Client, s3Media } from "../src/s3";

export const A = "project-a";
export const B = "project-b";
const keysA = generateProjectKeys();
export const keysB = generateProjectKeys();
export const agentA = newSecret("cvk");
export const agentB = newSecret("cvk");
export const revoked = newSecret("cvk");
export const greedyAgent = newSecret("cvk");
export const alice = signReporter({ project: A, id: "alice", name: "Alice" }, keysA.privateKey);
export const bob = signReporter({ project: A, id: "bob", name: "Bob" }, keysA.privateKey);

export const pglite = new PGlite();
export const database: Database = {
  transaction: (work) =>
    pglite.transaction(async (tx) => {
      await tx.exec("set local role app");
      return work(async (sql, params) => (await tx.query<Record<string, unknown>>(sql, params)).rows);
    }),
};
export const PUBLIC_URL = "https://clickvox.test";
export const PASSWORD = "correct horse battery";

/** Everything the server tried to send. An address containing "666" fails. */
export const sent: (Message & { readonly channel: string; readonly to: string })[] = [];
const recorder = (channel: string): Messenger => ({
  async send(to, message) {
    if (to.includes("666")) throw new Error("unreachable");
    sent.push({ channel, to, ...message });
  },
});
export const messengers = { email: recorder("email"), telegram: recorder("telegram") };

for (const migration of ["001_init", "002_accounts"]) {
  await pglite.exec(await readFile(new URL(`../migrations/${migration}.sql`, import.meta.url), "utf8"));
}
await pglite.exec("create role app; grant select, insert, update, delete on all tables in schema public to app;");
for (const [id, keys] of [[A, keysA], [B, keysB]] as const) {
  await pglite.query("insert into projects (id, name, public_key) values ($1, $1, $2)", [id, keys.publicKey]);
}
for (const [id, key, projects] of [
  ["agent-a", agentA, [A]],
  ["agent-b", agentB, [B]],
  ["revoked", revoked, [A]],
  ["greedy", greedyAgent, [A, B]],
] as const) {
  await pglite.query("insert into access_keys (id, hash, kind, name) values ($1, $2, 'agent', $1)", [id, hashSecret(key)]);
  for (const project of projects) await pglite.query("insert into access_key_projects values ($1, $2)", [id, project]);
}
await pglite.query("update access_keys set revoked_at = now() where id = 'revoked'");
const passwordHash = await hashPassword(PASSWORD);
for (const [id, projects] of [["ada", { [A]: "owner", [B]: "owner" }], ["max", { [A]: "member" }], ["eve", { [B]: "owner" }]] as const) {
  await pglite.query("insert into accounts (id, email, name, password_hash) values ($1, $1 || '@team.test', $1, $2)", [id, passwordHash]);
  for (const [project, role] of Object.entries(projects)) {
    await pglite.query("insert into account_projects values ($1, $2, $3)", [id, project, role]);
  }
}

let count = 0;
const s3 = s3Client({
  region: "auto",
  endpoint: "https://bucket.test",
  forcePathStyle: true,
  credentials: { accessKeyId: "id", secretAccessKey: "secret" },
});
const store = postgresAccounts(database);
const useCases = feedbackUseCases({
  feedbacks: postgresFeedbacks(database),
  traces: postgresTraces(database),
  media: s3Media(s3, "feedback"),
  notifier: teamNotifier(store, messengers, PUBLIC_URL),
  clock: { now: () => new Date() },
  ids: { next: () => `identifier-${++count}` },
});
export const appWith = (available: Messengers) =>
  httpApp(useCases, accountUseCases(store, { messengers: available, publicUrl: PUBLIC_URL }), postgresDirectory(database));
export const app = appWith(messengers);

export function call(token: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
export const withId = z.object({ id: z.string() });
export async function open(token: string): Promise<string> {
  const response = await call(token, "POST", "/api/feedbacks", { pageUrl: "/trips" });
  expect(response.status).toBe(201);
  const { id } = withId.parse(await response.json());
  expect((await call(token, "POST", `/api/feedbacks/${id}/submit`, { title: "On the left" })).status).toBe(200);
  return id;
}

const json = { "content-type": "application/json" };
/** What the dashboard does: the session travels in a cookie, from its own pages. */
export async function signIn(email: string, password = PASSWORD): Promise<string> {
  const response = await app.request("/api/session", { method: "POST", headers: json, body: JSON.stringify({ email, password }) });
  expect(response.status).toBe(204);
  return cookieOf(response);
}
export const cookieOf = (response: Response): string => (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
export const visit = (cookie: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(path, { method, headers: { ...json, cookie, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
export const inProject = (project: string) => ({ "x-clickvox-project": project });
