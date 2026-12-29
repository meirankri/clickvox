import { AsyncLocalStorage } from "node:async_hooks";
import { format } from "node:util";
import { redactEvent, type TraceEvent } from "@clickvox/core";
import { signReporter as sign, verifyReporter } from "@clickvox/token";

/** The person giving feedback, as your own session knows them. */
export interface Reporter {
  readonly project: string;
  readonly id: string;
  readonly name: string;
}

/** One hour pass for one person on one project. Call it on the server, for the people you invite. */
export const signReporter = (reporter: Reporter, privateKey: string): string => sign(reporter, privateKey);

export interface CaptureOptions {
  /** Address of the feedback server. */
  readonly server: string;
  readonly project: string;
  readonly publicKey: string;
}

/** Anything with a `query` method shaped like node-postgres (Pool or Client). */
interface Queryable {
  query(...args: unknown[]): unknown;
}

interface Recording {
  readonly requestId: string;
  readonly elapsed: () => number;
  readonly events: TraceEvent[];
}

const MAX_EVENTS = 500;
const MAX_TEXT = 10_000;
const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const LEVELS = ["debug", "info", "log", "warn", "error"] as const;

/**
 * Collects console output and SQL of the requests made by a reporter who is recording, and only those.
 * The browser asks with headers; nothing is collected unless they carry a token this project signed.
 * What is collected goes to the feedback server directly, never back to the browser.
 */
export function createCapture(options: CaptureOptions) {
  const current = new AsyncLocalStorage<Recording>();

  const record = (event: (recording: Recording) => TraceEvent): void => {
    const recording = current.getStore();
    if (recording && recording.events.length < MAX_EVENTS) recording.events.push(redactEvent(event(recording)));
  };

  async function send(token: string, feedback: string, events: readonly TraceEvent[]): Promise<void> {
    if (events.length === 0) return;
    try {
      const response = await fetch(new URL(`/api/feedbacks/${feedback}/trace`, options.server), {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ events }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) console.warn(`[clickvox] trace refused (${response.status})`);
    } catch (error) {
      console.warn("[clickvox] trace not sent", error);
    }
  }

  return {
    /** Wraps the handling of one request. Transparent when nobody is recording. */
    async run<T>(headers: Headers, work: () => Promise<T>): Promise<T> {
      const token = headers.get("x-clickvox-token") ?? "";
      const feedback = headers.get("x-clickvox-feedback") ?? "";
      const requestId = headers.get("x-clickvox-request") ?? "";
      const sentAt = Number(headers.get("x-clickvox-t"));
      if (!token || !SAFE_ID.test(feedback) || !SAFE_ID.test(requestId) || !(sentAt >= 0 && sentAt < 86_400_000)) return work();
      if (verifyReporter(token, options.publicKey)?.project !== options.project) return work();

      const startedAt = performance.now();
      const events: TraceEvent[] = [];
      try {
        return await current.run({ requestId, events, elapsed: () => sentAt + performance.now() - startedAt }, work);
      } finally {
        // Not awaited: the reporter's page must not wait for the feedback tool.
        void send(token, feedback, events);
      }
    },

    /** Call once at startup. The original output is untouched. */
    watchConsole(target: Pick<Console, (typeof LEVELS)[number]> = console): void {
      for (const level of LEVELS) {
        const original = target[level].bind(target);
        target[level] = (...args: unknown[]) => {
          record(({ requestId, elapsed }) => ({
            t: elapsed(),
            type: "server_log",
            requestId,
            level,
            text: format(...args).slice(0, MAX_TEXT),
          }));
          original(...args);
        };
      }
    },

    /** Records statements with their placeholders. Parameter values are never read. */
    watchQueries<T extends Queryable>(client: T): T {
      const original = client.query.bind(client);
      client.query = (...args: unknown[]) => {
        const result = original(...args);
        if (!current.getStore() || !(result instanceof Promise)) return result;
        const statement = statementOf(args[0]).slice(0, MAX_TEXT);
        const startedAt = performance.now();
        const done = (rowCount?: number) =>
          record(({ requestId, elapsed }) => ({
            t: elapsed(),
            type: "query",
            requestId,
            statement,
            durationMs: performance.now() - startedAt,
            ...(rowCount === undefined ? {} : { rowCount }),
          }));
        return result.then(
          (value: unknown) => {
            done(rowCountOf(value));
            return value;
          },
          (error: unknown) => {
            done();
            throw error;
          },
        );
      };
      return client;
    },
  };
}

function statementOf(query: unknown): string {
  if (typeof query === "string") return query;
  if (typeof query === "object" && query !== null && "text" in query) return String(query.text);
  return "[unknown statement]";
}

function rowCountOf(result: unknown): number | undefined {
  if (typeof result !== "object" || result === null || !("rowCount" in result)) return undefined;
  return typeof result.rowCount === "number" ? result.rowCount : undefined;
}
