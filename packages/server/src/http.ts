import { DomainError, feedbackId, isTeam, type FailureCode, type FeedbackUseCases, type ProjectScope } from "@clickvox/core";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import { authenticate, hashAccessKey, type AccessDirectory, type AccessKey } from "./access";
import { serveMcp } from "./mcp";
import { requests } from "./schemas";

const HTTP_STATUS = { not_found: 404, forbidden: 403, invalid: 400, conflict: 409 } as const satisfies Record<FailureCode, number>;

const COOKIE = "clickvox_session";
const cookieOptions = { httpOnly: true, secure: true, sameSite: "Strict", path: "/api" } as const;
const session = ({ name, projects }: AccessKey) => ({ name, projects });

export interface HttpOptions {
  /** Serves the dashboard's files. */
  readonly dashboard?: MiddlewareHandler;
  /** Where the browser loads videos and pictures from. */
  readonly mediaOrigin?: string;
}

export function httpApp(useCases: FeedbackUseCases, directory: AccessDirectory, { dashboard, mediaOrigin = "" }: HttpOptions = {}) {
  const app = new Hono<{ Variables: { scope: ProjectScope } }>();

  // The widget calls from the client's site. Open to any origin because nothing relies on cookies:
  // without a signed token, a page gets nothing.
  app.use("/api/*", cors({ origin: "*", allowHeaders: ["authorization", "content-type", "x-clickvox-project"] }));
  app.use(bodyLimit({ maxSize: 5 * 1024 * 1024 }));
  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        connectSrc: ["'self'", mediaOrigin].filter(Boolean),
        mediaSrc: ["'self'", mediaOrigin].filter(Boolean),
        imgSrc: ["'self'", mediaOrigin].filter(Boolean),
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
      },
      // The widget reads answers from the client's site.
      crossOriginResourcePolicy: "cross-origin",
    }),
  );
  app.get("/health", (c) => c.json({ ok: true }));
  app.get("/favicon.ico", (c) => c.body(null, 204));

  if (dashboard) app.get("/dashboard/*", dashboard);

  // The dashboard's session: the key sits in a cookie that scripts cannot read. Developers only.
  app.post("/api/session", async (c) => {
    const { key } = requests.session.parse(await c.req.json());
    const found = await directory.activeKey(hashAccessKey(key));
    if (found?.kind !== "developer") return c.json({ error: "Unauthorized" }, 401);
    setCookie(c, COOKIE, key, { ...cookieOptions, maxAge: 30 * 24 * 3600 });
    return c.json(session(found));
  });
  app.get("/api/session", async (c) => {
    const found = await directory.activeKey(hashAccessKey(getCookie(c, COOKIE) ?? ""));
    return found?.kind === "developer" ? c.json(session(found)) : c.json({ error: "Unauthorized" }, 401);
  });
  app.delete("/api/session", (c) => {
    deleteCookie(c, COOKIE, cookieOptions);
    return c.body(null, 204);
  });

  app.use(async (c, next) => {
    const bearer = /^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "")?.[1];
    // The cookie only counts for the dashboard's own pages, never for a request coming from another site.
    const ownPage = (c.req.header("sec-fetch-site") ?? "same-origin") === "same-origin";
    const token = bearer ?? (ownPage ? getCookie(c, COOKIE) : undefined);
    const scope = token && (await authenticate(directory, token, c.req.header("x-clickvox-project")));
    if (!scope) return c.json({ error: "Unauthorized" }, 401);
    c.set("scope", scope);
    c.header("cache-control", "no-store");
    return next();
  });

  app.all("/mcp", (c) => {
    const scope = c.get("scope");
    if (!isTeam(scope.actor)) throw new DomainError("forbidden", "Reserved to the team");
    return serveMcp(c.req.raw, scope, useCases);
  });

  app.get("/api/feedbacks", async (c) => c.json(await useCases.list(c.get("scope"), requests.list.parse(c.req.query()))));
  app.post("/api/feedbacks", async (c) =>
    c.json(await useCases.open(c.get("scope"), requests.open.parse(await c.req.json())), 201),
  );
  app.get("/api/feedbacks/:id", async (c) => c.json(await useCases.details(c.get("scope"), feedbackId(c.req.param("id")))));
  app.post("/api/feedbacks/:id/trace", async (c) => {
    const { events } = requests.trace.parse(await c.req.json());
    await useCases.appendTrace(c.get("scope"), feedbackId(c.req.param("id")), events);
    return c.body(null, 204);
  });
  app.post("/api/feedbacks/:id/media", async (c) =>
    c.json(await useCases.addMedia(c.get("scope"), feedbackId(c.req.param("id")), requests.media.parse(await c.req.json())), 201),
  );
  app.post("/api/feedbacks/:id/submit", async (c) =>
    c.json(await useCases.submit(c.get("scope"), feedbackId(c.req.param("id")), requests.submit.parse(await c.req.json()).title)),
  );
  app.delete("/api/feedbacks/:id", async (c) => {
    await useCases.discard(c.get("scope"), feedbackId(c.req.param("id")));
    return c.body(null, 204);
  });
  app.post("/api/feedbacks/:id/kind", async (c) =>
    c.json(await useCases.classify(c.get("scope"), feedbackId(c.req.param("id")), requests.kind.parse(await c.req.json()).kind)),
  );
  app.post("/api/feedbacks/:id/start", async (c) => c.json(await useCases.start(c.get("scope"), feedbackId(c.req.param("id")))));
  app.post("/api/feedbacks/:id/complete", async (c) =>
    c.json(await useCases.complete(c.get("scope"), feedbackId(c.req.param("id")))),
  );
  app.post("/api/feedbacks/:id/question", async (c) => {
    const { text } = requests.message.parse(await c.req.json());
    return c.json(await useCases.ask(c.get("scope"), feedbackId(c.req.param("id")), text));
  });
  app.post("/api/feedbacks/:id/answer", async (c) => {
    const { text } = requests.message.parse(await c.req.json());
    return c.json(await useCases.answer(c.get("scope"), feedbackId(c.req.param("id")), text));
  });

  app.onError((error, c) => {
    if (error instanceof DomainError) return c.json({ error: error.message }, HTTP_STATUS[error.code]);
    if (error instanceof z.ZodError || error instanceof SyntaxError || error instanceof TypeError) {
      return c.json({ error: "Invalid request" }, 400);
    }
    console.error("[http]", error);
    return c.json({ error: "Internal error" }, 500);
  });
  return app;
}
