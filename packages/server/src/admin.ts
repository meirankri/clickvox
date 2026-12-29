import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { projectId } from "@clickvox/core";
import { generateProjectKeys } from "@clickvox/token";
import pg from "pg";
import { hashAccessKey, newAccessKey } from "./access";

const USAGE = `Usage (with ADMIN_DATABASE_URL):
  admin migrate                              tables, and the "clickvox_app" role (password in APP_DB_PASSWORD)
  admin project <id> <name>                  prints the keys to install in the application
  admin key <agent|developer> <name> <project...>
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
    grant select, insert on trace_events to clickvox_app;`);
}

async function createProject(client: pg.Client, id: string, name: string): Promise<void> {
  const keys = generateProjectKeys();
  await client.query("insert into projects (id, name, public_key) values ($1, $2, $3)", [projectId(id), name, keys.publicKey]);
  console.log(`CLICKVOX_PROJECT=${id}\nCLICKVOX_PUBLIC_KEY=${keys.publicKey}\nCLICKVOX_PRIVATE_KEY=${keys.privateKey}`);
  console.log("The private key is not stored: keep it in the application's server secrets.");
}

async function createKey(client: pg.Client, kind: string, name: string, projects: readonly string[]): Promise<void> {
  if (kind !== "agent" && kind !== "developer") throw new Error(USAGE);
  if (projects.length === 0 || (kind === "agent" && projects.length > 1)) {
    throw new Error("An agent key opens exactly one project; a developer key, one or more.");
  }
  const id = randomUUID();
  const key = newAccessKey();
  await client.query("insert into access_keys (id, hash, kind, name) values ($1, $2, $3, $4)", [id, hashAccessKey(key), kind, name]);
  for (const project of projects) await client.query("insert into access_key_projects values ($1, $2)", [id, project]);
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
  else if (command === "key" && first && second) await createKey(client, first, second, rest);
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
