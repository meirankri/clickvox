import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { feedbackUseCases } from "@clickvox/core";
import { generateProjectKeys, signReporter } from "@clickvox/token";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { hashAccessKey, newAccessKey } from "../src/access";
import { httpApp } from "../src/http";
import { assertRowSecurityApplies, postgresDirectory, postgresFeedbacks, postgresTraces, type Database } from "../src/postgres";
import { s3Client, s3Media } from "../src/s3";

const A = "project-a";
const B = "project-b";
const keysA = generateProjectKeys();
const keysB = generateProjectKeys();
const agentA = newAccessKey();
const agentB = newAccessKey();
const developer = newAccessKey();
const revoked = newAccessKey();
const greedyAgent = newAccessKey();
const alice = signReporter({ project: A, id: "alice", name: "Alice" }, keysA.privateKey);
const bob = signReporter({ project: A, id: "bob", name: "Bob" }, keysA.privateKey);

const pglite = new PGlite();
const database: Database = {
  transaction: (work) =>
    pglite.transaction(async (tx) => {
      await tx.exec("set local role app");
      return work(async (sql, params) => (await tx.query<Record<string, unknown>>(sql, params)).rows);
    }),
};
let app: ReturnType<typeof httpApp>;

beforeAll(async () => {
  await pglite.exec(await readFile(new URL("../migrations/001_init.sql", import.meta.url), "utf8"));
  await pglite.exec("create role app; grant select, insert, update, delete on all tables in schema public to app;");
  for (const [id, keys] of [[A, keysA], [B, keysB]] as const) {
    await pglite.query("insert into projects (id, name, public_key) values ($1, $1, $2)", [id, keys.publicKey]);
  }
  for (const [id, key, kind, projects] of [
    ["agent-a", agentA, "agent", [A]],
    ["agent-b", agentB, "agent", [B]],
    ["developer", developer, "developer", [A, B]],
    ["revoked", revoked, "agent", [A]],
    ["greedy", greedyAgent, "agent", [A, B]],
  ] as const) {
    await pglite.query("insert into access_keys (id, hash, kind, name) values ($1, $2, $3, $1)", [id, hashAccessKey(key), kind]);
    for (const project of projects) await pglite.query("insert into access_key_projects values ($1, $2)", [id, project]);
  }
  await pglite.query("update access_keys set revoked_at = now() where id = 'revoked'");
  let count = 0;
  const s3 = s3Client({
    region: "auto",
    endpoint: "https://bucket.test",
    forcePathStyle: true,
    credentials: { accessKeyId: "id", secretAccessKey: "secret" },
  });
  app = httpApp(
    feedbackUseCases({
      feedbacks: postgresFeedbacks(database),
      traces: postgresTraces(database),
      media: s3Media(s3, "feedback"),
      clock: { now: () => new Date() },
      ids: { next: () => `identifier-${++count}` },
    }),
    postgresDirectory(database),
  );
});

function call(token: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const withId = z.object({ id: z.string() });
async function open(token: string): Promise<string> {
  const response = await call(token, "POST", "/api/feedbacks", { pageUrl: "/trips" });
  expect(response.status).toBe(201);
  const { id } = withId.parse(await response.json());
  expect((await call(token, "POST", `/api/feedbacks/${id}/submit`, { title: "On the left" })).status).toBe(200);
  return id;
}
const rpcResult = z.object({ result: z.object({ isError: z.boolean().optional(), content: z.array(z.object({ text: z.string() })) }) });
async function tool(token: string, name: string, args: unknown) {
  const response = await call(token, "POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, {
    accept: "application/json, text/event-stream",
  });
  const { result } = rpcResult.parse(await response.json());
  return { failed: result.isError ?? false, text: result.content[0]?.text ?? "" };
}

describe("who gets in", () => {
  it("refuses missing, unknown and revoked keys", async () => {
    expect((await app.request("/api/feedbacks")).status).toBe(401);
    expect((await call("cvk_unknown", "GET", "/api/feedbacks")).status).toBe(401);
    expect((await call(revoked, "GET", "/api/feedbacks")).status).toBe(401);
  });

  it("refuses a token for project A signed with the key of project B", async () => {
    const forged = signReporter({ project: A, id: "alice", name: "Alice" }, keysB.privateKey);
    expect((await call(forged, "GET", "/api/feedbacks")).status).toBe(401);
  });

  it("refuses an agent key opened on several projects, and an agent asking for another project", async () => {
    expect((await call(greedyAgent, "GET", "/api/feedbacks", undefined, { "x-clickvox-project": A })).status).toBe(401);
    expect((await call(agentB, "GET", "/api/feedbacks", undefined, { "x-clickvox-project": A })).status).toBe(401);
  });

  it("makes a developer with several projects say which one", async () => {
    expect((await call(developer, "GET", "/api/feedbacks")).status).toBe(401);
    expect((await call(developer, "GET", "/api/feedbacks", undefined, { "x-clickvox-project": A })).status).toBe(200);
  });

  it("keeps reporters out of the MCP server", async () => {
    expect((await call(alice, "POST", "/mcp", {})).status).toBe(403);
  });
});

describe("dashboard session", () => {
  const login = (key: string) =>
    app.request("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) });

  it("opens for a developer key only, in a cookie scripts cannot read", async () => {
    expect((await login(agentA)).status).toBe(401);
    expect((await login("wrong")).status).toBe(401);
    const response = await login(developer);
    expect(await response.json()).toMatchObject({ projects: [{ id: A }, { id: B }] });
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Secure/);
    const list = (site: string) =>
      app.request("/api/feedbacks", {
        headers: { cookie: cookie.split(";")[0] ?? "", "x-clickvox-project": A, "sec-fetch-site": site },
      });
    expect((await list("same-origin")).status).toBe(200);
    expect((await list("cross-site")).status).toBe(401);
  });
});

it("erases a cancelled draft and its trace, in this project only", async () => {
  const id = withId.parse(await (await call(alice, "POST", "/api/feedbacks", { pageUrl: "/" })).json()).id;
  await call(alice, "POST", `/api/feedbacks/${id}/trace`, { events: [{ t: 1, type: "navigation", url: "/" }] });
  expect((await call(bob, "DELETE", `/api/feedbacks/${id}`)).status).toBe(404);
  expect((await call(alice, "DELETE", `/api/feedbacks/${id}`)).status).toBe(204);
  expect((await pglite.query("select 1 from trace_events where feedback_id = $1", [id])).rows).toHaveLength(0);
});

describe("isolation", () => {
  it("answers 404 across projects and across reporters", async () => {
    const id = await open(alice);
    expect((await call(alice, "GET", `/api/feedbacks/${id}`)).status).toBe(200);
    expect((await call(bob, "GET", `/api/feedbacks/${id}`)).status).toBe(404);
    expect((await call(agentB, "GET", `/api/feedbacks/${id}`)).status).toBe(404);
    expect(await tool(agentB, "get_feedback", { id })).toEqual({ failed: true, text: "Feedback not found" });
  });

  it("is also enforced by the database, for a query that forgot the project", async () => {
    await open(alice);
    const count = (project: string | null) =>
      database.transaction(async (query) => {
        if (project) await query("select set_config('clickvox.project_id', $1, true)", [project]);
        return (await query("select id from feedbacks")).length;
      });
    expect(await count(A)).toBeGreaterThan(0);
    expect(await count(B)).toBe(0);
    expect(await count(null)).toBe(0);
  });

  it("refuses to start with a role that skips row level security", async () => {
    await expect(assertRowSecurityApplies(database)).resolves.toBeUndefined();
    const superuser: Database = {
      transaction: (work) => pglite.transaction((tx) => work(async (sql, params) => (await tx.query(sql, params)).rows as unknown[])),
    };
    await expect(assertRowSecurityApplies(superuser)).rejects.toThrow(/bypasses/);
  });
});

it("lets an agent carry a feedback from start to finish over MCP", async () => {
  const id = await open(alice);
  const events = [
    { t: 5, type: "click", selector: "#menu", label: "Menu", x: 1, y: 2 },
    { t: 9, type: "query", requestId: "r1", statement: "select * from trips where id = $1", durationMs: 3 },
  ];
  expect((await call(alice, "POST", `/api/feedbacks/${id}/trace`, { events })).status).toBe(204);

  const seen = await tool(agentA, "get_feedback", { id });
  expect(seen.text).toContain("#menu");
  expect(seen.text).toContain("select * from trips");
  await tool(agentA, "start_feedback", { id });
  await tool(agentA, "ask_question", { id, text: "On mobile too?" });
  expect((await call(alice, "POST", `/api/feedbacks/${id}/answer`, { text: "Yes" })).status).toBe(200);

  const proof = await tool(agentA, "add_proof", { id, role: "after", contentType: "image/png", sizeBytes: 42 });
  const { uploadUrl } = z.object({ uploadUrl: z.string() }).parse(JSON.parse(proof.text));
  const url = new URL(uploadUrl);
  expect(url.pathname).toMatch(new RegExp(`^/feedback/projects/${A}/${id}/`));
  expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
  expect(uploadUrl).not.toContain("checksum-crc32");

  expect((await tool(agentA, "complete_feedback", { id })).failed).toBe(false);
  const done = await call(alice, "GET", `/api/feedbacks/${id}`);
  expect(await done.json()).toMatchObject({ feedback: { status: "done" }, media: [{ role: "after" }] });
});

it("refuses the second of two simultaneous changes", async () => {
  const id = await open(alice);
  const answers = await Promise.all([1, 2].map(() => call(agentA, "POST", `/api/feedbacks/${id}/start`)));
  expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
});

it("answers 400 to malformed requests", async () => {
  expect((await call(alice, "POST", "/api/feedbacks", { pageUrl: 3 })).status).toBe(400);
  expect((await call(alice, "GET", "/api/feedbacks/..%2Fx")).status).toBe(400);
});
