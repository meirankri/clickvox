# Install Clickvox

These instructions are for a coding agent installing Clickvox in an existing web application. Follow the steps in order, and do not move on until the check at the end of a step passes.

There are two parts: a **Clickvox server** (one for all your projects) and a **small integration** in the application. If the server already exists, start at step 3 with the four `CLICKVOX_*` values.

## 0. Before you start

Read the application first: framework, how a request is handled, how the signed-in user is known on the server, where security headers are set, how the database is queried.

Ask the person you work for, in one message:

1. **Who may give feedback?** Everyone signed in, or a list of people. If the application has pages without sign-in, the button must not appear there.
2. **Where should the server, the Postgres database and the bucket live?** Local only, or which host. Do not create paid resources or deploy without their agreement.
3. **Do the people invited know that their screen, their voice and the application's data are recorded?**

Needed: Node 20.19 or later, `pnpm`, a Postgres database whose owner can create a role, and a private S3 compatible bucket (AWS S3, Cloudflare R2, MinIO…). Everything outside `localhost` must be on HTTPS, otherwise browsers refuse to record.

Never commit, print or send to the browser: `CLICKVOX_PRIVATE_KEY`, the `cvk_` keys, the database and bucket credentials.

## 1. Start the server

```bash
git clone --branch v0.1.0 https://github.com/meirankri/clickvox.git
cd clickvox && pnpm install && pnpm -r build
cd packages/server

export ADMIN_DATABASE_URL=postgres://owner:...@host/db   # owner of the database, for these commands only
export APP_DB_PASSWORD=...                               # choose one: password of the limited role "clickvox_app"
pnpm admin migrate
```

Then start it, from `packages/server`, with the **limited** role. It refuses to start with a superuser.

```bash
DATABASE_URL=postgres://clickvox_app:$APP_DB_PASSWORD@host/db \
S3_BUCKET=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... \
S3_ENDPOINT=... S3_REGION=... \
PORT=4400 pnpm start
```

`S3_ENDPOINT` is for buckets outside AWS. `S3_REGION` is `auto` by default; on AWS, give the real region.

The bucket stays private, with a CORS rule that allows `GET` and `PUT`, with any header, from two origins: the application's and the Clickvox server's.

**Local bucket for a trial**, without any account. Put this in `cors.xml`, with the application's real port:

```xml
<CORSConfiguration><CORSRule>
  <AllowedOrigin>http://localhost:3000</AllowedOrigin><AllowedOrigin>http://localhost:4400</AllowedOrigin>
  <AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedHeader>*</AllowedHeader>
</CORSRule></CORSConfiguration>
```

```bash
npx s3rver -d ./bucket -a localhost -p 9000 --configure-bucket clickvox cors.xml   # ./bucket must exist
# S3_ENDPOINT=http://localhost:9000 S3_REGION=us-east-1 S3_BUCKET=clickvox S3_ACCESS_KEY_ID=S3RVER S3_SECRET_ACCESS_KEY=S3RVER
```

**Check:** `curl https://your-server/health` answers `{"ok":true}`.

## 2. Create the project and the keys

Still in `packages/server`, with `ADMIN_DATABASE_URL`:

```bash
pnpm admin project my-project "My project"   # id: 8 to 64 letters, digits, - or _
pnpm admin key developer Ada my-project      # opens the dashboard
pnpm admin key agent Claude my-project       # opens the MCP server, for this project only
```

The first command prints `CLICKVOX_PROJECT`, `CLICKVOX_PUBLIC_KEY` and `CLICKVOX_PRIVATE_KEY`. Each key is shown **once**. `pnpm admin revoke <key id>` cancels one.

**Check:** `https://your-server/dashboard/` opens with the developer key.

## 3. Plug it into the application

Install the two packages (not on npm yet):

```bash
npm install https://github.com/meirankri/clickvox/releases/download/v0.1.0/clickvox-node-0.1.0.tgz \
            https://github.com/meirankri/clickvox/releases/download/v0.1.0/clickvox-widget-0.1.0.tgz
```

Give the application's **server** four secrets: `CLICKVOX_SERVER` (the server's address), `CLICKVOX_PROJECT`, `CLICKVOX_PUBLIC_KEY` and `CLICKVOX_PRIVATE_KEY`. None of them may have a public prefix such as `NEXT_PUBLIC_` or `VITE_`.

### Server: one module

```ts
import { createCapture, signReporter } from "@clickvox/node";

const { CLICKVOX_SERVER: server, CLICKVOX_PROJECT: project, CLICKVOX_PUBLIC_KEY: publicKey, CLICKVOX_PRIVATE_KEY: privateKey } = process.env;
// Without its settings, Clickvox stays off: no button, nothing collected.
const settings = server && project && publicKey && privateKey ? { server, project, publicKey, privateKey } : null;

const capture = settings && createCapture(settings);
capture?.watchConsole();
// With node-postgres, wrap the pool where it is created: const db = capture ? capture.watchQueries(pool) : pool;

/** Wrap the handling of each request. Does nothing unless this person is recording. */
export const withFeedback = <T>(headers: Headers, work: () => Promise<T>): Promise<T> =>
  capture ? capture.run(headers, work) : work();

/** What the browser needs to show the button. */
export const feedbackAccess = (user: { id: string; name: string }) =>
  settings && {
    server: settings.server,
    token: signReporter({ project: settings.project, id: user.id, name: user.name }, settings.privateKey),
  };
```

### Server: one route

Add `GET /api/feedback-access`. It reads the signed-in user **from the server's own session**, never from the request's parameters, and answers `feedbackAccess(user)` in JSON. For anyone who is not signed in or not invited, it answers `204` with no body. Send `Cache-Control: no-store`.

### Server: every API request

Pass each request through `withFeedback`, in the one place they all go through:

```ts
// Next.js route handler, Hono, or anything with a standard Request
export const POST = (request: Request) => withFeedback(request.headers, () => handle(request));
```

With Express or plain Node, build the `Headers` first: see [`examples/demo/server.ts`](examples/demo/server.ts).

### Page: the button

Mount it once, for the whole application, in the browser only. In React:

```tsx
"use client";
import { useEffect } from "react";

type Access = { server: string; token: string };

async function readAccess(): Promise<Access | null> {
  const response = await fetch("/api/feedback-access");
  return response.status === 200 ? ((await response.json()) as Access) : null;
}

export function FeedbackButton() {
  useEffect(() => {
    let left = false;
    let unmount: (() => void) | undefined;
    void (async () => {
      const access = await readAccess();
      if (!access || left) return;
      const { mountFeedback } = await import("@clickvox/widget");
      const remove = await mountFeedback({ server: access.server, getToken: async () => (await readAccess())?.token });
      if (left) remove();
      else unmount = remove;
    })().catch((error: unknown) => console.warn("Clickvox is unavailable", error));
    return () => {
      left = true;
      unmount?.();
    };
  }, []);
  return null;
}
```

Without React, `await mountFeedback({ server, getToken })` in a module script is enough.

### Security headers

Only if the application already sends them:

- `Permissions-Policy`: allow `microphone=(self)` and `display-capture=(self)`.
- `Content-Security-Policy`: add the Clickvox server and the bucket to `connect-src`; add `blob:` and the bucket to `media-src` and `img-src`.

**Check:**

- signed in as an invited person, "Faire un retour" appears at the bottom right;
- signed out, `/api/feedback-access` answers 204 and there is no button;
- the application's tests, types and production build still pass;
- `CLICKVOX_PRIVATE_KEY` is not in the files sent to the browser: search the build for its value.

## 4. Connect the agent

```bash
claude mcp add --transport http clickvox https://your-server/mcp --header "Authorization: Bearer cvk_..."
```

For another agent, declare an HTTP MCP server with the same address and header. Keep the key out of the repository.

The agent also needs a way to transcribe sound, because the request is usually spoken. For example, on the machine where it runs:

```bash
ffmpeg -i recording.webm -vn -ac 1 -ar 16000 voice.wav
whisper-cli -m ggml-large-v3-turbo.bin -l auto -f voice.wav
```

**Check:** `list_feedbacks` answers a list, empty for now.

## 5. Try it for real

Ask the person to do this, since a browser asks for the screen and the microphone:

1. click "Faire un retour", accept, click around, say what should change, then "J'ai terminé";
2. give it a title and send it.

Then, through MCP, read the feedback, transcribe the recording and tell them what they did and what they asked for. If it matches, the installation is done. Give them the dashboard's address, and tell them where each secret is stored.

## If something is wrong

| What you see | Why |
|---|---|
| No button | `/api/feedback-access` answers 204, or one of the four secrets is missing |
| 401 from the Clickvox server | The keys do not belong to `CLICKVOX_PROJECT`, or the agent key was revoked |
| The recording does not start | Page not on HTTPS, `Permissions-Policy`, or the person refused |
| The video does not upload | The bucket's CORS rule does not allow `PUT` from the application's origin |
| The video does not play in the dashboard | The bucket's CORS rule does not allow the Clickvox server's origin |
| No server logs or SQL | The request does not go through `withFeedback`, or the pool is not wrapped |
| The server refuses to start | `DATABASE_URL` uses the owner instead of `clickvox_app` |
