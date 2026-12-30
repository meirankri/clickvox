import { DomainError, type FeedbackRepository, type ProjectScope, type TraceRepository } from "@clickvox/core";
import type { Pool } from "pg";
import { z } from "zod";
import type { AccessDirectory } from "./access";
import { storedFeedback, traceEvent } from "./schemas";

export type Query = (sql: string, params?: unknown[]) => Promise<readonly unknown[]>;

export interface Database {
  transaction<T>(work: (query: Query) => Promise<T>): Promise<T>;
}

export function pgDatabase(pool: Pool): Database {
  return {
    async transaction(work) {
      const client = await pool.connect();
      let failure: Error | undefined;
      try {
        await client.query("begin");
        const result = await work(async (sql, params) => (await client.query<Record<string, unknown>>(sql, params)).rows);
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch((cause: unknown) => {
          failure = cause instanceof Error ? cause : new Error(String(cause));
        });
        throw error;
      } finally {
        client.release(failure);
      }
    },
  };
}

/** Superusers skip row level security: starting with one would silently remove the second lock. */
export async function assertRowSecurityApplies(database: Database): Promise<void> {
  const rows = await database.transaction((query) =>
    query("select (rolsuper or rolbypassrls) as bypass from pg_roles where rolname = current_user"),
  );
  if (z.array(z.object({ bypass: z.boolean() })).parse(rows)[0]?.bypass !== false) {
    throw new Error("DATABASE_URL uses a role that bypasses row level security. Use an ordinary role.");
  }
}

function inProject<T>(database: Database, scope: ProjectScope, work: (query: Query) => Promise<T>): Promise<T> {
  return database.transaction(async (query) => {
    await query("select set_config('clickvox.project_id', $1, true)", [scope.projectId]);
    return work(query);
  });
}

const documents = z.array(z.object({ document: storedFeedback }));

export function postgresFeedbacks(database: Database): FeedbackRepository {
  return {
    find: (scope, id) =>
      inProject(database, scope, async (query) => {
        const rows = await query("select document from feedbacks where project_id = $1 and id = $2", [scope.projectId, id]);
        return documents.parse(rows)[0]?.document;
      }),
    list: (scope, { status }) =>
      inProject(database, scope, async (query) => {
        const reporter = scope.actor.kind === "reporter" ? scope.actor.id : null;
        const rows = await query(
          `select document from feedbacks
           where project_id = $1 and ($2::text is null or status = $2) and ($3::text is null or reporter_id = $3)
           order by created_at desc`,
          [scope.projectId, status ?? null, reporter],
        );
        return documents.parse(rows).map((row) => row.document);
      }),
    insert: (scope, feedback) =>
      inProject(database, scope, async (query) => {
        await query(
          `insert into feedbacks (project_id, id, reporter_id, status, version, document, created_at)
           values ($1, $2, $3, $4, $5, $6, $7)`,
          [
            scope.projectId,
            feedback.id,
            feedback.reporter.id,
            feedback.status,
            feedback.version,
            JSON.stringify(feedback),
            feedback.createdAt.toISOString(),
          ],
        );
      }),
    remove: (scope, id) =>
      inProject(database, scope, async (query) => {
        await query("delete from feedbacks where project_id = $1 and id = $2", [scope.projectId, id]);
      }),
    update: (scope, previous, next) =>
      inProject(database, scope, async (query) => {
        const rows = await query(
          `update feedbacks set status = $4, version = $5, document = $6
           where project_id = $1 and id = $2 and version = $3 returning id`,
          [scope.projectId, next.id, previous.version, next.status, next.version, JSON.stringify(next)],
        );
        if (rows.length === 0) throw new DomainError("conflict", "The feedback changed meanwhile, read it again");
      }),
  };
}

export function postgresTraces(database: Database): TraceRepository {
  return {
    append: (scope, id, events) =>
      inProject(database, scope, async (query) => {
        await query(
          `insert into trace_events (project_id, feedback_id, event)
           select $1, $2, value from jsonb_array_elements($3::jsonb)`,
          [scope.projectId, id, JSON.stringify(events)],
        );
      }),
    read: (scope, id) =>
      inProject(database, scope, async (query) => {
        const rows = await query(
          "select event from trace_events where project_id = $1 and feedback_id = $2 order by seq",
          [scope.projectId, id],
        );
        return z.array(z.object({ event: traceEvent })).parse(rows).map((row) => row.event);
      }),
  };
}

const holders = z.array(z.object({ id: z.string(), name: z.string(), projects: z.array(z.string()) }));

export function postgresDirectory(database: Database): AccessDirectory {
  return {
    async publicKeyOf(project) {
      const rows = await database.transaction((query) => query("select public_key from projects where id = $1", [project]));
      return z.array(z.object({ public_key: z.string() })).parse(rows)[0]?.public_key;
    },
    async agentKey(hash) {
      const rows = await database.transaction((query) =>
        query(
          `select k.id, k.name, json_agg(a.project_id) as projects
           from access_keys k join access_key_projects a on a.access_key_id = k.id
           where k.hash = $1 and k.kind = 'agent' and k.revoked_at is null group by k.id`,
          [hash],
        ),
      );
      return holders.parse(rows)[0];
    },
    async session(hash) {
      const rows = await database.transaction((query) =>
        query(
          `select a.id, a.name, json_agg(p.project_id) as projects
           from sessions s join accounts a on a.id = s.account_id join account_projects p on p.account_id = a.id
           where s.hash = $1 and s.expires_at > now() group by a.id`,
          [hash],
        ),
      );
      return holders.parse(rows)[0];
    },
  };
}
