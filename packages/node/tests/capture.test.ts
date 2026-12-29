import { generateProjectKeys, signReporter } from "@clickvox/token";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createCapture } from "../src";

const keys = generateProjectKeys();
const token = signReporter({ project: "project-a", id: "alice", name: "Alice" }, keys.privateKey);
const headers = (value: string, requestId = "request-1") =>
  new Headers({ "x-clickvox-token": value, "x-clickvox-feedback": "feedback-1", "x-clickvox-request": requestId, "x-clickvox-t": "100" });

const post = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
const silent = () => ({ debug: vi.fn(), info: vi.fn(), log: vi.fn(), warn: vi.fn(), error: vi.fn() });
const sent = () => post.mock.calls.map(([, init]) => String(init?.body));
let output: ReturnType<typeof silent>;
let capture: ReturnType<typeof createCapture>;

beforeEach(() => {
  vi.stubGlobal("fetch", post);
  output = silent();
  capture = createCapture({ server: "https://feedback.test", project: "project-a", publicKey: keys.publicKey });
  capture.watchConsole(output);
});
afterEach(() => {
  post.mockClear();
  vi.unstubAllGlobals();
});

it("records logs and SQL of the recorded request, without parameter values", async () => {
  const client = capture.watchQueries({ query: vi.fn<(...args: unknown[]) => unknown>(async () => ({ rowCount: 2 })) });
  const result = await capture.run(headers(token), async () => {
    output.log("loading", { trip: 4 });
    await client.query("select * from trips where owner = $1", ["private-value"]);
    return "page";
  });
  expect(result).toBe("page");
  expect(sent()).toHaveLength(1);
  expect(sent()[0]).toContain("select * from trips where owner = $1");
  expect(sent()[0]).toContain("loading { trip: 4 }");
  expect(sent()[0]).not.toContain("private-value");
});

it("collects nothing without a valid token of this very project", async () => {
  const other = signReporter({ project: "project-b", id: "alice", name: "Alice" }, keys.privateKey);
  const forged = signReporter({ project: "project-a", id: "alice", name: "Alice" }, generateProjectKeys().privateKey);
  const original = silent();
  output = { ...original };
  capture.watchConsole(output);
  for (const value of ["", "anything", other, forged]) {
    await capture.run(headers(value), async () => output.log("other visitor"));
  }
  expect(post).not.toHaveBeenCalled();
  expect(original.log).toHaveBeenCalledTimes(4);
});

it("does not mix simultaneous requests", async () => {
  await Promise.all(
    ["request-1", "request-2"].map((id) =>
      capture.run(headers(token, id), async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        output.log(`for ${id}`);
      }),
    ),
  );
  for (const body of sent()) expect(new Set(body.match(/request-\d/g)).size).toBe(1);
  expect(sent()).toHaveLength(2);
});

it("never breaks the page when the feedback server is down, and lets the page's own errors through", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  post.mockRejectedValueOnce(new Error("down"));
  await expect(capture.run(headers(token), async () => (output.log("x"), "page"))).resolves.toBe("page");
  await expect(capture.run(headers(token), () => Promise.reject(new Error("bug")))).rejects.toThrow("bug");
});
