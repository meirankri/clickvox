import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Account, AccountUseCases } from "./accounts";
import { requests } from "./schemas";

const COOKIE = "clickvox_session";
const cookieOptions = { httpOnly: true, secure: true, sameSite: "Strict", path: "/api" } as const;

/** The session, in a cookie that scripts cannot read. It only counts for the dashboard's own pages, never for a request coming from another site. */
export const sessionOf = (c: Context): string | undefined =>
  (c.req.header("sec-fetch-site") ?? "same-origin") === "same-origin" ? getCookie(c, COOKIE) : undefined;

/** Signing in, and what concerns the person rather than a project. */
export function accountRoutes(accounts: AccountUseCases) {
  const app = new Hono<{ Variables: { account: Account; session: string } }>();
  const open = (c: Context, session: string) => {
    setCookie(c, COOKIE, session, { ...cookieOptions, maxAge: 30 * 24 * 3600 });
    return c.body(null, 204);
  };

  app.post("/session", async (c) => {
    const { email, password } = requests.signIn.parse(await c.req.json());
    return open(c, await accounts.signIn(email, password));
  });
  app.delete("/session", async (c) => {
    const session = sessionOf(c);
    if (session) await accounts.signOut(session);
    deleteCookie(c, COOKIE, cookieOptions);
    return c.body(null, 204);
  });
  app.post("/password/forgot", async (c) => {
    await accounts.forgotPassword(requests.email.parse(await c.req.json()).email);
    return c.body(null, 204);
  });
  app.post("/password/reset", async (c) => {
    const { link, password } = requests.resetPassword.parse(await c.req.json());
    await accounts.resetPassword(link, password);
    return c.body(null, 204);
  });
  // The link travels in the body: addresses end up in logs.
  app.post("/invitation", async (c) => c.json(await accounts.invitation(requests.link.parse(await c.req.json()).link)));
  app.post("/invitation/accept", async (c) => {
    const { link, name, password } = requests.accept.parse(await c.req.json());
    return open(c, await accounts.accept(link, name, password));
  });

  app.use("/account/*", async (c, next) => {
    const session = sessionOf(c);
    const account = session && (await accounts.account(session));
    if (!account) return c.json({ error: "Unauthorized" }, 401);
    c.set("account", account);
    c.set("session", session);
    c.header("cache-control", "no-store");
    return next();
  });
  app.get("/account", (c) => c.json({ ...c.get("account"), channels: accounts.channels() }));
  app.post("/account/password", async (c) => {
    const { current, next } = requests.changePassword.parse(await c.req.json());
    await accounts.changePassword(c.get("account"), c.get("session"), current, next);
    return c.body(null, 204);
  });
  app.put("/account/notifications", async (c) => {
    await accounts.saveNotifications(c.get("account"), requests.notifications.parse(await c.req.json()));
    return c.body(null, 204);
  });
  app.post("/account/notifications/test", async (c) => c.json(await accounts.testNotifications(c.get("account"))));
  return app;
}
