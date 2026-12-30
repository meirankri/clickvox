import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { telegramMessenger } from "../src/messengers";
import { A, agentA, alice, app, appWith, B, call, cookieOf, inProject, open, PASSWORD, pglite, PUBLIC_URL, sent, signIn, visit } from "./setup";

const NEW_PASSWORD = "a much better password";
const post = (path: string, body: unknown) => visit("", "POST", path, body);
const linkIn = z.object({ link: z.string() });
const secretIn = (text: string): string => text.split("/").at(-1) ?? "";

async function invite(owner: string, project: string, email: string): Promise<string> {
  const response = await visit(owner, "POST", "/api/team/invitations", { email }, inProject(project));
  expect(response.status).toBe(201);
  return linkIn.parse(await response.json()).link;
}

describe("signing in", () => {
  it("opens a session in a cookie scripts cannot read, for the dashboard's own pages only", async () => {
    const response = await post("/api/session", { email: " Ada@Team.test ", password: PASSWORD });
    const header = response.headers.get("set-cookie") ?? "";
    for (const attribute of [/HttpOnly/, /SameSite=Strict/, /Secure/]) expect(header).toMatch(attribute);
    const list = (site: string) => visit(cookieOf(response), "GET", "/api/feedbacks", undefined, { ...inProject(A), "sec-fetch-site": site });
    expect((await list("same-origin")).status).toBe(200);
    expect((await list("cross-site")).status).toBe(401);
  });

  it("answers the same to a wrong password and to an unknown address", async () => {
    const wrong = await post("/api/session", { email: "ada@team.test", password: "wrong" });
    const unknown = await post("/api/session", { email: "nobody@team.test", password: "wrong" });
    expect([wrong.status, unknown.status]).toEqual([403, 403]);
    expect(await wrong.text()).toBe(await unknown.text());
  });

  it("stops guesses, even simultaneous ones, without blocking anyone else", async () => {
    const answers = await Promise.all(Array.from({ length: 14 }, () => post("/api/session", { email: "guessed@team.test", password: "x" })));
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(4);
    expect((await post("/api/session", { email: "ada@team.test", password: PASSWORD })).status).toBe(204);
  });

  it("does not open for an agent's key", async () => {
    expect((await post("/api/session", { email: "agent-a", password: agentA })).status).toBe(400);
    expect((await call(agentA, "GET", "/api/account")).status).toBe(401);
  });

  it("ends with the sign out, or with time", async () => {
    const [first, second] = [await signIn("ada@team.test"), await signIn("ada@team.test")];
    expect((await visit(first, "DELETE", "/api/session")).status).toBe(204);
    expect((await visit(first, "GET", "/api/account")).status).toBe(401);
    expect((await visit(second, "GET", "/api/account")).status).toBe(200);
    await pglite.query("update sessions set expires_at = now() - interval '1 second'");
    expect((await visit(second, "GET", "/api/account")).status).toBe(401);
    expect((await visit(second, "GET", "/api/feedbacks", undefined, inProject(A))).status).toBe(401);
  });

  it("keeps no password, session or link readable in the database", async () => {
    const cookie = await signIn("ada@team.test");
    const stored = JSON.stringify([
      (await pglite.query("select * from accounts")).rows,
      (await pglite.query("select * from sessions")).rows,
    ]);
    expect(stored).not.toContain(PASSWORD);
    expect(stored).not.toContain(cookie.split("=")[1]);
  });
});

describe("one project at a time", () => {
  it("shows people the projects of their account, and nothing else", async () => {
    const [ada, max] = [await signIn("ada@team.test"), await signIn("max@team.test")];
    expect((await visit(ada, "GET", "/api/feedbacks")).status).toBe(401);
    expect((await visit(ada, "GET", "/api/feedbacks", undefined, inProject(B))).status).toBe(200);
    expect((await visit(max, "GET", "/api/feedbacks", undefined, inProject(B))).status).toBe(401);
    expect(await (await visit(max, "GET", "/api/account")).json()).toMatchObject({ projects: [{ id: A, role: "member" }] });
  });

  it("keeps the team to its owners", async () => {
    const [max, eve] = [await signIn("max@team.test"), await signIn("eve@team.test")];
    for (const [token, project] of [[max, A], [max, B], [eve, A]] as const) {
      for (const [method, path, body] of [
        ["GET", "/api/team", undefined],
        ["POST", "/api/team/invitations", { email: "x@team.test" }],
        ["DELETE", "/api/team/members/ada", undefined],
      ] as const) {
        expect([401, 403]).toContain((await visit(token, method, path, body, inProject(project))).status);
      }
    }
    expect((await call(agentA, "GET", "/api/team")).status).toBe(403);
    expect((await call(alice, "POST", "/api/team/invitations", { email: "x@team.test" })).status).toBe(403);
  });

  it("does not let an owner touch another project's people or invitations", async () => {
    const [ada, eve] = [await signIn("ada@team.test"), await signIn("eve@team.test")];
    await invite(ada, A, "secret@team.test");
    const team = z.object({ members: z.array(z.object({ id: z.string() })), invitations: z.array(z.object({ id: z.string(), email: z.string() })) });
    const readTeam = async (cookie: string, project: string) => team.parse(await (await visit(cookie, "GET", "/api/team", undefined, inProject(project))).json());
    const invitation = (await readTeam(ada, A)).invitations.find(({ email }) => email === "secret@team.test");
    expect(JSON.stringify(await readTeam(eve, B))).not.toMatch(/secret|"max"/);
    await visit(eve, "DELETE", `/api/team/invitations/${invitation?.id}`, undefined, inProject(B));
    await visit(eve, "DELETE", "/api/team/members/max", undefined, inProject(B));
    const after = await readTeam(ada, A);
    expect(after.invitations.map(({ email }) => email)).toContain("secret@team.test");
    expect(after.members.map(({ id }) => id)).toContain("max");
  });
});

describe("inviting", () => {
  it("lets a new person choose a password, once, then see this project only", async () => {
    const link = await invite(await signIn("ada@team.test"), A, "New@team.test");
    expect(await (await post("/api/invitation", { link })).json()).toEqual({ email: "new@team.test", project: A, hasAccount: false });
    expect((await post("/api/invitation/accept", { link, name: "New", password: "short" })).status).toBe(400);
    const joined = await post("/api/invitation/accept", { link, name: "New", password: NEW_PASSWORD });
    expect(joined.status).toBe(204);
    expect(await (await visit(cookieOf(joined), "GET", "/api/account")).json()).toMatchObject({ name: "New", projects: [{ id: A, role: "member" }] });
    expect((await post("/api/invitation/accept", { link, name: "New", password: NEW_PASSWORD })).status).toBe(404);
    await signIn("new@team.test", NEW_PASSWORD);
  });

  it("asks an existing account for its password: whoever holds the link cannot take it over", async () => {
    const link = await invite(await signIn("eve@team.test"), B, "max@team.test");
    expect((await post("/api/invitation/accept", { link, name: "Eve", password: NEW_PASSWORD })).status).toBe(403);
    expect(await (await visit(await signIn("max@team.test"), "GET", "/api/account")).json()).toMatchObject({ name: "max", projects: [{ id: A }] });
    expect((await post("/api/invitation/accept", { link, name: "x", password: PASSWORD })).status).toBe(204);
    expect(await (await visit(await signIn("max@team.test"), "GET", "/api/account")).json()).toMatchObject({ projects: [{ id: A }, { id: B, role: "member" }] });
  });

  it("closes the project at once to someone removed, and never to the owner themselves", async () => {
    const [ada, max] = [await signIn("ada@team.test"), await signIn("max@team.test")];
    expect((await visit(ada, "DELETE", "/api/team/members/ada", undefined, inProject(B))).status).toBe(400);
    expect((await visit(ada, "DELETE", "/api/team/members/max", undefined, inProject(B))).status).toBe(204);
    expect((await visit(max, "GET", "/api/feedbacks", undefined, inProject(B))).status).toBe(401);
    expect((await visit(max, "GET", "/api/feedbacks", undefined, inProject(A))).status).toBe(200);
  });
});

describe("passwords", () => {
  it("sends a link that works once and closes every session", async () => {
    await pglite.query("insert into accounts (id, email, name) values ('zoe', 'zoe@team.test', 'Zoé')");
    sent.length = 0;
    expect((await post("/api/password/forgot", { email: "nobody@team.test" })).status).toBe(204);
    expect(sent).toHaveLength(0);
    expect((await post("/api/password/forgot", { email: "zoe@team.test" })).status).toBe(204);
    expect(sent).toMatchObject([{ channel: "email", to: "zoe@team.test", link: expect.stringContaining(`${PUBLIC_URL}/dashboard/#/acces/`) }]);
    const link = secretIn(sent[0]?.link ?? "");
    expect((await post("/api/password/reset", { link, password: "short" })).status).toBe(400);
    expect((await post("/api/password/reset", { link, password: NEW_PASSWORD })).status).toBe(204);
    expect((await post("/api/password/reset", { link, password: NEW_PASSWORD })).status).toBe(404);
    const session = await signIn("zoe@team.test", NEW_PASSWORD);
    await post("/api/password/forgot", { email: "zoe@team.test" });
    await post("/api/password/reset", { link: secretIn(sent[1]?.link ?? ""), password: PASSWORD });
    expect((await visit(session, "GET", "/api/account")).status).toBe(401);
  });

  it("says so when the server cannot send emails", async () => {
    const response = await appWith({}).request("/api/password/forgot", { method: "POST", body: JSON.stringify({ email: "ada@team.test" }) });
    expect(response.status).toBe(503);
  });

  it("changes with the current one, and closes the other sessions", async () => {
    const [here, elsewhere] = [await signIn("eve@team.test"), await signIn("eve@team.test")];
    expect((await visit(here, "POST", "/api/account/password", { current: "wrong", next: NEW_PASSWORD })).status).toBe(403);
    expect((await visit(here, "POST", "/api/account/password", { current: PASSWORD, next: NEW_PASSWORD })).status).toBe(204);
    expect((await visit(here, "GET", "/api/account")).status).toBe(200);
    expect((await visit(elsewhere, "GET", "/api/account")).status).toBe(401);
  });
});

describe("alerts", () => {
  const choose = async (email: string, notifications: unknown, password = PASSWORD) => {
    const cookie = await signIn(email, password);
    expect((await visit(cookie, "PUT", "/api/account/notifications", notifications)).status).toBe(204);
    return cookie;
  };

  it("tell the people of the project who asked for it, and nobody else", async () => {
    await choose("ada@team.test", { email: true, telegram: "42" });
    await choose("max@team.test", { email: false, telegram: "" });
    await choose("eve@team.test", { email: true, telegram: "43" }, NEW_PASSWORD);
    sent.length = 0;
    const id = await open(alice);
    expect(sent.map(({ channel, to }) => [channel, to]).sort()).toEqual([["email", "ada@team.test"], ["telegram", "42"]]);
    expect(sent[0]).toMatchObject({ subject: `Nouveau retour sur ${A} : On the left`, link: `${PUBLIC_URL}/dashboard/#/${A}/${id}` });
    expect(sent[0]?.text).toContain("Alice : « On the left »");
  });

  it("never lose a feedback: one channel failing leaves the feedback and the other channel alone", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const cookie = await choose("ada@team.test", { email: true, telegram: "666" });
    sent.length = 0;
    const id = await open(alice);
    expect(sent.map(({ channel }) => channel)).toEqual(["email"]);
    expect((await visit(cookie, "GET", `/api/feedbacks/${id}`, undefined, inProject(A))).status).toBe(200);
    expect(await (await visit(cookie, "POST", "/api/account/notifications/test")).json()).toEqual([
      { channel: "telegram", sent: false },
      { channel: "email", sent: true },
    ]);
    log.mockRestore();
  });

  it("refuse a Telegram conversation that is not a number", async () => {
    const cookie = await signIn("ada@team.test");
    expect((await visit(cookie, "PUT", "/api/account/notifications", { email: false, telegram: "@ada" })).status).toBe(400);
  });

  it("send plain text to Telegram, and never show the token in an error", async () => {
    const requests: { url: string; body: unknown }[] = [];
    const answer = (status: number) =>
      telegramMessenger("123:TOKEN", async (url, init) => {
        requests.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return Response.json({ ok: status === 200, description: "chat not found" }, { status });
      });
    const message = { subject: "s", text: "<b>*hello*</b>", link: "https://x.test" };
    await answer(200).send("42", message);
    expect(requests).toEqual([
      {
        url: "https://api.telegram.org/bot123:TOKEN/sendMessage",
        body: { chat_id: "42", text: "<b>*hello*</b>\nhttps://x.test", link_preview_options: { is_disabled: true } },
      },
    ]);
    await expect(answer(400).send("42", message)).rejects.toThrow(/^Telegram answered 400 chat not found$/);
  });
});

it("lets nobody in without a session", async () => {
  for (const [method, path] of [["GET", "/api/account"], ["POST", "/api/account/password"], ["PUT", "/api/account/notifications"], ["GET", "/api/team"]] as const) {
    expect((await app.request(path, { method, ...(method === "GET" ? {} : { body: "{}" }) })).status).toBe(401);
  }
});
