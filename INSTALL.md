# Install Clickvox

These instructions are for a coding agent installing Clickvox in an existing web application. Follow the steps in order, and do not move on until the check at the end of a step passes.

There are two parts: a **Clickvox server** (one for all your projects) and a **small integration** in the application. If the server already exists, start at step 3 with the four `CLICKVOX_*` values.

## 0. Before you start

Read the application first: framework, how a request is handled, how the signed-in user is known on the server, where security headers are set, how the database is queried.

Ask the person you work for, in one message:

1. **Who may give feedback?** Everyone signed in, or a list of people. If the application has pages without sign-in, the button must not appear there. If its sign-in does not prove who is there (demo accounts, no password), give each person a private invitation link instead: see step 3.
2. **Where should the server, the Postgres database and the bucket live?** Local only, or which host. Do not create paid resources or deploy without their agreement.
3. **Do the people invited know that their screen, their voice and the application's data are recorded?**

Needed: Node 20.19 or later, `pnpm`, a Postgres database whose owner can create a role, and a private S3 compatible bucket (AWS S3, Cloudflare R2, MinIO…). Everything outside `localhost` must be on HTTPS, otherwise browsers refuse to record.

Never commit, send to the browser or print in your conversation: `CLICKVOX_PRIVATE_KEY`, the `cvk_` keys, the database and bucket credentials. The commands below write them to a private file, outside any repository.

## 1. Start the server

```bash
git clone --branch v0.2.0 https://github.com/meirankri/clickvox.git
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
HOST=127.0.0.1 PORT=4400 pnpm start
```

It keeps running: start it in the background, and keep its process id to stop it later. `HOST=127.0.0.1` keeps it on this machine; remove it on a host.

Optional, so that the team is told about each new feedback. Without them, the dashboard works the same:

| Variable | What it is |
|---|---|
| `PUBLIC_URL` | The server's address, for the links in messages. Needed by the other two |
| `TELEGRAM_BOT_TOKEN` | A bot created with [@BotFather](https://t.me/BotFather) |
| `SMTP_URL`, `MAIL_FROM` | Any email provider: `smtps://user:password@host`, and the sender's address. Also used for forgotten passwords |

`S3_ENDPOINT` is for buckets outside AWS. `S3_REGION` is `auto` by default; on AWS, give the real region.

The bucket stays private, with a CORS rule that allows `GET` and `PUT`, with any header, from two origins: the application's and the Clickvox server's.

**Local bucket**, for a trial only, without any account. Put this in `cors.xml`, with the application's real port:

```xml
<CORSConfiguration><CORSRule>
  <AllowedOrigin>http://localhost:3000</AllowedOrigin><AllowedOrigin>http://localhost:4400</AllowedOrigin>
  <AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedHeader>*</AllowedHeader>
</CORSRule></CORSConfiguration>
```

```bash
mkdir -p bucket
npx s3rver -d ./bucket -a localhost -p 9000 --configure-bucket clickvox cors.xml   # keeps running, like the server
# S3_ENDPOINT=http://localhost:9000 S3_REGION=us-east-1 S3_BUCKET=clickvox S3_ACCESS_KEY_ID=S3RVER S3_SECRET_ACCESS_KEY=S3RVER
```

### Or host everything on Neon

[Neon](https://neon.com) can run the three parts: database, private bucket and server. [`neon.ts`](neon.ts) describes them. The free plan has monthly limits, above which Neon pauses the project: check them with the person first.

```bash
npm install -g neon && neon login
neon projects create --name clickvox --database clickvox --region-id aws-eu-central-1 --no-secrets   # a region with Functions and Object Storage
neon link --project-id <id> --no-env-pull     # from the root of the repository
```

Put three values in `~/.clickvox/neon.env` (private file, values between single quotes because of the `&`):

- `ADMIN_DATABASE_URL`: the owner's address, from `neon connection-string --database-name clickvox`;
- `APP_DB_PASSWORD`: a long random password;
- `CLICKVOX_DATABASE_URL`: the address given by `neon connection-string --database-name clickvox --pooled`, with `clickvox_app` and that password in place of the owner's.

Alerts are optional: add `CLICKVOX_PUBLIC_URL`, `CLICKVOX_TELEGRAM_BOT_TOKEN`, `CLICKVOX_SMTP_URL` and `CLICKVOX_MAIL_FROM` once the first deployment has printed the server's address, then deploy again. A variable missing from this file is removed from the server.

```bash
(set -a; . ~/.clickvox/neon.env; cd packages/server && pnpm admin migrate)
pnpm -r build && neon deploy --env ~/.clickvox/neon.env --no-env-pull   # prints the server's address
```

Neon buckets accept every origin by default: there is no CORS rule to add. The files still open only through signed links.

**Check:** `curl https://your-server/health` answers `{"ok":true}`.

## 2. Create the project, the first account and the agent's key

Still in `packages/server`, with `ADMIN_DATABASE_URL`:

```bash
umask 077 && mkdir -p ~/.clickvox
pnpm admin project my-project "My project" > ~/.clickvox/my-project.txt       # id: 8 to 64 letters, digits, - or _
PUBLIC_URL=https://your-server pnpm admin account ada@example.com Ada my-project > ~/.clickvox/ada.txt   # opens the dashboard
pnpm admin key Claude my-project > ~/.clickvox/my-project-agent.txt           # opens the MCP server, for this project only
```

The first file holds `CLICKVOX_PROJECT`, `CLICKVOX_PUBLIC_KEY` and `CLICKVOX_PRIVATE_KEY`; the second, a link to choose a password, once, within 24 hours; the last, a key id and a `cvk_` key. The server does not keep the private key or the `cvk_` keys, so these files are the only copy. `pnpm admin revoke <key id>` cancels a `cvk_` key.

The first account owns the project: it invites the others from the dashboard's settings. `pnpm admin password <email>` prints a new link for someone who forgot their password, when the server sends no email.

**Check:** the person opens the link, chooses a password and signs in to `https://your-server/dashboard/`. In the settings, they can ask to be told about new feedback, and receive a test message.

## 3. Plug it into the application

Install the two packages (not on npm yet):

```bash
npm install https://github.com/meirankri/clickvox/releases/download/v0.1.1/clickvox-node-0.1.1.tgz \
            https://github.com/meirankri/clickvox/releases/download/v0.1.1/clickvox-widget-0.1.1.tgz
```

Give the application's **server** four secrets: `CLICKVOX_SERVER` (the server's address), `CLICKVOX_PROJECT`, `CLICKVOX_PUBLIC_KEY` and `CLICKVOX_PRIVATE_KEY`. None of them may have a public prefix such as `NEXT_PUBLIC_` or `VITE_`.

On a developer's machine they go in the application's local environment file (`.env.local` with Next.js), once you have checked that git ignores it. Restart the application afterwards.

```bash
git check-ignore .env.local && grep '^CLICKVOX_' ~/.clickvox/my-project.txt >> .env.local && echo 'CLICKVOX_SERVER=http://localhost:4400' >> .env.local
```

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

**Without a real sign-in**, do not trust the account the browser names: people see their own recordings again. Keep one long random code per person in a server secret, add a route `GET /api/feedback-invitation/<code>` that stores a valid code in an `HttpOnly`, `Secure` cookie and redirects to the application, and take the person's identity from that code only. Removing a code cuts the access, within an hour at most.

### Server: every API request

Pass each API request through `withFeedback`. If they all go through one place (tRPC, Hono, Express), wrap that place. Next.js has none: wrap each exported handler of each `route.ts`.

```ts
type Context = { params: Promise<{ id: string }> };
export const GET = (request: Request, context: Context) => withFeedback(request.headers, () => handle(request, context));
```

The server's logs and SQL are only collected for requests the page makes to its own address. Those of Server Components and Server Actions are not.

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

If people can sign in or change account without a page load, give the component the user as a key, so that it starts again: `<FeedbackButton key={user?.id} />`.

Without React, `await mountFeedback({ server, getToken })` in a module script is enough.

### Security headers

Only if the application already sends them:

- `Permissions-Policy`: allow `microphone=(self)` and `display-capture=(self)`.
- `Content-Security-Policy`: add the Clickvox server and the bucket to `connect-src`; add `blob:` and the bucket to `media-src` and `img-src`.

**Check:**

- signed in as an invited person, "Faire un retour" appears at the bottom right;
- signed out, `/api/feedback-access` answers 204 and there is no button;
- the application's tests, types and production build still pass;
- the private key is not in the files sent to the browser. With Next.js, after a production build, this must answer 0:
  `grep -rlF -- "$(sed -n 's/^CLICKVOX_PRIVATE_KEY=//p' .env.local)" .next/static | wc -l`

## 4. Connect the agent

```bash
KEY=$(sed -n 's/^key (shown once): //p' ~/.clickvox/my-project-agent.txt)
claude mcp add --transport http clickvox https://your-server/mcp --header "Authorization: Bearer $KEY"
```

This changes the person's own configuration: ask first. The tools appear in the **next** session. Until then, call the server directly:

```bash
curl -s https://your-server/mcp -H "Authorization: Bearer $KEY" \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_feedbacks","arguments":{}}}'
```

For another agent, declare an HTTP MCP server with the same address and header. Keep the key out of the repository.

The agent also needs a way to transcribe sound, because the request is usually spoken. For example, on a Mac:

```bash
brew install ffmpeg whisper-cpp
curl -LO https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin   # 1.6 GB, once
ffmpeg -i recording.webm -vn -ac 1 -ar 16000 voice.wav
whisper-cli -m ggml-large-v3-turbo.bin -l auto -f voice.wav
```

**Check:** `list_feedbacks` answers a list, empty for now.

## 5. Try it for real

Ask the person to do this, since a browser asks for the screen and the microphone:

1. click "Faire un retour", accept, click around, say what should change, then "J'ai terminé";
2. give it a title and send it.

Then, through MCP, read the feedback, download the recording at once (its link lasts five minutes), transcribe it and tell them what they did and what they asked for. If it matches, the installation is done. Give them the dashboard's address, and tell them where each secret is stored.

## If something is wrong

| What you see | Why |
|---|---|
| No button | `/api/feedback-access` answers 204, or one of the four secrets is missing |
| 401 from the Clickvox server | The keys do not belong to `CLICKVOX_PROJECT`, or the agent key was revoked |
| The recording does not start | Page not on HTTPS, `Permissions-Policy`, or the person refused |
| The video does not upload | The bucket's CORS rule does not allow `PUT` from the application's origin |
| The video does not play in the dashboard | The bucket's CORS rule does not allow the Clickvox server's origin |
| No server logs or SQL | The request does not go through `withFeedback`, or the pool is not wrapped |
| The server refuses to start | `DATABASE_URL` uses the owner instead of `clickvox_app`, or an alert is set without `PUBLIC_URL` |
| No Telegram message | The person has not written to the bot first, or the number is not theirs. The server's log gives Telegram's answer |
