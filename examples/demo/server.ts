import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createCapture, signReporter } from "@clickvox/node";
import pg from "pg";

/** A small application with the feedback tool plugged in: the three marked places are all it takes. */
const env = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing`);
  return value;
};
const project = env("CLICKVOX_PROJECT");

// 1. Server side: logs and SQL of the recorded requests.
const capture = createCapture({ server: env("CLICKVOX_SERVER"), project, publicKey: env("CLICKVOX_PUBLIC_KEY") });
capture.watchConsole();
const db = capture.watchQueries(new pg.Pool({ connectionString: env("DEMO_DATABASE_URL") }));

const page = (await readFile(new URL("index.html", import.meta.url), "utf8")).replace("%SERVER%", env("CLICKVOX_SERVER"));
const widget = await readFile(new URL("../../packages/widget/dist/index.js", import.meta.url));

createServer((request, response) => {
  const headers = new Headers(Object.entries(request.headers).map(([name, value]) => [name, String(value)]));
  const send = (status: number, type: string, body: string | Buffer): void => {
    response.writeHead(status, { "content-type": type }).end(body);
  };
  // 2. Every request goes through the capture, which does nothing unless someone is recording.
  capture
    .run(headers, async () => {
      const { pathname } = new URL(request.url ?? "/", "http://demo");
      if (pathname === "/widget.js") return send(200, "text/javascript", widget);
      if (pathname === "/api/feedback-token") {
        // 3. Your own session decides who may give feedback, and under which name.
        const user = { id: "alice", name: "Alice" };
        return send(200, "text/plain", signReporter({ project, ...user }, env("CLICKVOX_PRIVATE_KEY")));
      }
      const id = /^\/api\/trips\/(\d+)$/.exec(pathname)?.[1];
      if (id) {
        console.log(`loading trip ${id}`);
        const { rows } = await db.query<{ name: string; travellers: number }>("select name, travellers from trips where id = $1", [id]);
        return send(rows[0] ? 200 : 404, "application/json", JSON.stringify(rows[0] ?? { error: "Unknown trip" }));
      }
      return send(200, "text/html; charset=utf-8", page);
    })
    .catch((error: unknown) => {
      console.error(error);
      send(500, "text/plain", "Error");
    });
}).listen(Number(process.env["PORT"] ?? 4300), () => console.log("demo listening"));
