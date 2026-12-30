import { z } from "zod";
import type { AccountStore } from "./accounts";
import type { AlertDirectory } from "./alerts";
import type { Database } from "./postgres";

const role = z.enum(["owner", "member"]);
/** The account's columns, as the rest of the server knows them. */
const NOTIFICATIONS = "json_build_object('email', a.notify_email, 'telegram', coalesce(a.telegram_chat, '')) as notifications";
const notifications = z.object({ email: z.boolean(), telegram: z.string() });

/**
 * These tables are read before a project is known, so row level security does not cover them: every
 * query about a team names the project of its scope.
 */
export function postgresAccounts(database: Database): AccountStore & AlertDirectory {
  const run = async <T>(schema: z.ZodType<T>, sql: string, params: unknown[]): Promise<readonly T[]> =>
    z.array(schema).parse(await database.transaction((query) => query(sql, params)));
  const execute = async (sql: string, params: unknown[]): Promise<void> =>
    void (await database.transaction((query) => query(sql, params)));

  return {
    async credentials(email) {
      const rows = await run(z.object({ id: z.string(), password_hash: z.string().nullable() }), "select id, password_hash from accounts where email = $1", [email]);
      return rows[0] && { id: rows[0].id, passwordHash: rows[0].password_hash ?? undefined };
    },
    async bySession(session) {
      const schema = z.object({
        id: z.string(),
        email: z.string(),
        name: z.string(),
        projects: z.array(z.object({ id: z.string(), name: z.string(), role })),
        notifications,
      });
      const rows = await run(
        schema,
        `select a.id, a.email, a.name, ${NOTIFICATIONS},
           coalesce(json_agg(json_build_object('id', p.id, 'name', p.name, 'role', m.role) order by p.name)
             filter (where p.id is not null), '[]') as projects
         from sessions s join accounts a on a.id = s.account_id
         left join account_projects m on m.account_id = a.id left join projects p on p.id = m.project_id
         where s.hash = $1 and s.expires_at > now() group by a.id`,
        [session],
      );
      return rows[0];
    },
    openSession: (session, accountId) =>
      database.transaction(async (query) => {
        await query("delete from sessions where expires_at < now()");
        await query("insert into sessions (hash, account_id, expires_at) values ($1, $2, now() + interval '30 days')", [session, accountId]);
      }),
    closeSession: (session) => execute("delete from sessions where hash = $1", [session]),

    countAttempt: (email) =>
      database.transaction(async (query) => {
        await query("delete from password_attempts where at < now() - interval '15 minutes'");
        await query("insert into password_attempts (email) values ($1)", [email]);
        const rows = await query("select count(*)::int as count from password_attempts where email = $1", [email]);
        return z.array(z.object({ count: z.number() })).parse(rows)[0]?.count ?? 0;
      }),
    forgetAttempts: (email) => execute("delete from password_attempts where email = $1", [email]),

    changePassword: (accountId, passwordHash, keep) =>
      database.transaction(async (query) => {
        await query("update accounts set password_hash = $2 where id = $1", [accountId, passwordHash]);
        await query("delete from password_links where account_id = $1", [accountId]);
        await query("delete from sessions where account_id = $1 and hash <> $2", [accountId, keep]);
      }),
    addPasswordLink: (link, accountId) =>
      execute("insert into password_links (hash, account_id, expires_at) values ($1, $2, now() + interval '24 hours')", [link, accountId]),
    usePasswordLink: (link, passwordHash) =>
      database.transaction(async (query) => {
        const rows = await query("delete from password_links where hash = $1 and expires_at > now() returning account_id", [link]);
        const accountId = z.array(z.object({ account_id: z.string() })).parse(rows)[0]?.account_id;
        if (!accountId) return false;
        await query("update accounts set password_hash = $2 where id = $1", [accountId, passwordHash]);
        await query("delete from password_links where account_id = $1", [accountId]);
        await query("delete from sessions where account_id = $1", [accountId]);
        return true;
      }),
    saveNotifications: (accountId, { email, telegram }) =>
      execute("update accounts set notify_email = $2, telegram_chat = nullif($3, '') where id = $1", [accountId, email, telegram]),

    async roleOf({ projectId, actor }) {
      const rows = await run(z.object({ role }), "select role from account_projects where project_id = $1 and account_id = $2", [projectId, actor.id]);
      return rows[0]?.role;
    },
    team: async ({ projectId }) => ({
      members: await run(
        z.object({ id: z.string(), name: z.string(), email: z.string(), role }),
        `select a.id, a.name, a.email, m.role from account_projects m join accounts a on a.id = m.account_id
         where m.project_id = $1 order by a.name`,
        [projectId],
      ),
      invitations: await run(
        z.object({ id: z.string(), email: z.string() }),
        "select id, email from invitations where project_id = $1 and expires_at > now() order by email",
        [projectId],
      ),
    }),
    removeMember: ({ projectId }, accountId) =>
      execute("delete from account_projects where project_id = $1 and account_id = $2", [projectId, accountId]),
    invite: ({ projectId }, id, link, email) =>
      execute(
        `insert into invitations (id, hash, project_id, email, expires_at) values ($1, $2, $3, $4, now() + interval '7 days')
         on conflict (project_id, email) do update set id = excluded.id, hash = excluded.hash, expires_at = excluded.expires_at`,
        [id, link, projectId, email],
      ),
    cancelInvitation: ({ projectId }, id) => execute("delete from invitations where project_id = $1 and id = $2", [projectId, id]),
    async invitation(link) {
      const rows = await run(
        z.object({ email: z.string(), project: z.string(), hasAccount: z.boolean() }),
        `select i.email, p.name as project, exists (select 1 from accounts a where a.email = i.email) as "hasAccount"
         from invitations i join projects p on p.id = i.project_id where i.hash = $1 and i.expires_at > now()`,
        [link],
      );
      return rows[0];
    },
    accept: (link, accountId, created) =>
      database.transaction(async (query) => {
        const rows = await query("delete from invitations where hash = $1 and expires_at > now() returning project_id, email", [link]);
        const found = z.array(z.object({ project_id: z.string(), email: z.string() })).parse(rows)[0];
        if (!found) return false;
        if (created) {
          await query("insert into accounts (id, email, name, password_hash) values ($1, $2, $3, $4)", [
            accountId,
            found.email,
            created.name,
            created.passwordHash,
          ]);
        }
        await query("insert into account_projects (account_id, project_id, role) values ($1, $2, 'member') on conflict do nothing", [
          accountId,
          found.project_id,
        ]);
        return true;
      }),

    async recipients({ projectId }) {
      const projects = await run(z.object({ name: z.string() }), "select name from projects where id = $1", [projectId]);
      const people = await run(
        z.object({ email: z.string(), notifications }),
        `select a.email, ${NOTIFICATIONS} from account_projects m join accounts a on a.id = m.account_id
         where m.project_id = $1 and (a.notify_email or a.telegram_chat is not null)`,
        [projectId],
      );
      return { project: projects[0]?.name ?? projectId, people };
    },
  };
}
