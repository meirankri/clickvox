import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { projectId } from "@clickvox/core";
import { generateProjectKeys } from "@clickvox/token";
import pg from "pg";
import { hashSecret, newSecret } from "./access";

const USAGE = `Usage (with ADMIN_DATABASE_URL):
  admin migrate                              tables, and the "clickvox_app" role (password in APP_DB_PASSWORD)
  admin project <id> <name>                  prints the keys to install in the application
  admin account <email> <name> <project...>  someone who opens the dashboard and invites others; prints a link
  admin password <email>                     prints a link to choose a new password
  admin key <name> <project>                 an agent's key
  admin revoke <key id>`;

const MIGRATIONS = new URL("../migrations/", import.meta.url);

async function migrate(client: pg.Client): Promise<void> {
  const password = process.env["APP_DB_PASSWORD"];
  if (!password) throw new Error("APP_DB_PASSWORD is missing");
  await client.query("create table if not exists migrations (name text primary key)");
  const applied = new Set((await client.query<{ name: string }>("select name from migrations")).rows.map((row) => row.name));
  for (const name of (await readdir(MIGRATIONS)).filter((file) => file.endsWith(".sql")).sort()) {
    if (applied.has(name)) continue;
    await client.query(await readFile(new URL(name, MIGRATIONS), "utf8"));
    await client.query("insert into migrations values ($1)", [name]);
    console.log(`applied ${name}`);
  }
  // The server's role reads projects and keys but cannot create any, and never owns a table.
  const role = await client.query("select 1 from pg_roles where rolname = 'clickvox_app'");
  // Managed databases let their owner create roles, but not touch these attributes afterwards.
  const verb = role.rowCount ? "alter role clickvox_app" : "create role clickvox_app login nosuperuser nobypassrls";
  await client.query(`${verb} password ${client.escapeLiteral(password)}`);
  await client.query(`
    grant usage on schema public to clickvox_app;
    grant select on projects, access_keys, access_key_projects to clickvox_app;
    grant select, insert, update, delete on feedbacks to clickvox_app;
    grant select, insert on trace_events to clickvox_app;
    grant select, insert, update on accounts to clickvox_app;
    grant select, insert, delete on account_projects, sessions, password_links, password_attempts to clickvox_app;
    grant select, insert, update, delete on invitations to clickvox_app;`);
}

async function createProject(client: pg.Client, id: string, name: string): Promise<void> {
  const keys = generateProjectKeys();
  await client.query("insert into projects (id, name, public_key) values ($1, $2, $3)", [projectId(id), name, keys.publicKey]);
  console.log(`CLICKVOX_PROJECT=${id}\nCLICKVOX_PUBLIC_KEY=${keys.publicKey}\nCLICKVOX_PRIVATE_KEY=${keys.privateKey}`);
  console.log("The private key is not stored: keep it in the application's server secrets.");
}

async function createAccount(client: pg.Client, email: string, name: string, projects: readonly string[]): Promise<void> {
  const id = randomUUID();
  await client.query("insert into accounts (id, email, name) values ($1, lower($2), $3)", [id, email, name]);
  for (const project of projects) await client.query("insert into account_projects values ($1, $2, 'owner')", [id, project]);
  await printPasswordLink(client, email);
}

async function printPasswordLink(client: pg.Client, email: string): Promise<void> {
  const link = newSecret("cvl");
  const result = await client.query(
    `insert into password_links (hash, account_id, expires_at)
     select $1, id, now() + interval '24 hours' from accounts where email = lower($2)`,
    [hashSecret(link), email],
  );
  if (!result.rowCount) throw new Error("No account with this email");
  const server = process.env["PUBLIC_URL"]?.replace(/\/+$/, "") ?? "https://your-server";
  console.log(`To choose a password, once, within 24 hours:\n${server}/dashboard/#/acces/${link}`);
}

async function createKey(client: pg.Client, name: string, project: string): Promise<void> {
  const id = randomUUID();
  const key = newSecret("cvk");
  await client.query("insert into access_keys (id, hash, kind, name) values ($1, $2, 'agent', $3)", [id, hashSecret(key), name]);
  await client.query("insert into access_key_projects values ($1, $2)", [id, project]);
  console.log(`key id: ${id}\nkey (shown once): ${key}`);
}

async function revoke(client: pg.Client, id: string): Promise<void> {
  const result = await client.query("update access_keys set revoked_at = now() where id = $1 and revoked_at is null", [id]);
  if (!result.rowCount) throw new Error("No active key with this id");
  console.log("revoked");
}

const [command, first, second, ...rest] = process.argv.slice(2);
const client = new pg.Client({ connectionString: process.env["ADMIN_DATABASE_URL"] });
await client.connect();
try {
  await client.query("begin");
  if (command === "migrate") await migrate(client);
  else if (command === "project" && first && second) await createProject(client, first, second);
  else if (command === "account" && first && second && rest.length > 0) await createAccount(client, first, second, rest);
  else if (command === "password" && first) await printPasswordLink(client, first);
  else if (command === "key" && first && second && rest.length === 0) await createKey(client, first, second);
  else if (command === "revoke" && first) await revoke(client, first);
  else throw new Error(USAGE);
  await client.query("commit");
} catch (error) {
  await client.query("rollback");
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end();
}
