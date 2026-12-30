# Clickvox

**Your users show the problem and say it out loud. Your coding agent gets everything it needs to fix it.**

A person clicks "Give feedback" in your application, shows what is wrong and explains it. Clickvox records the screen and the voice, and puts the clicks (with their selectors), page changes, console, network, server logs and SQL on the same timeline. Your agent reads it all through MCP, asks a question if something is unclear, attaches before/after pictures and closes the ticket. The person follows the progress from the same button.

![The feedback opened in the team's dashboard](docs/dashboard.png)

There is no AI inside: Clickvox collects and organises, and works with the agent you already use, or with none at all.

> Early version. The interface is in French only for now.

## Install it with your agent

Open your project in Claude Code, Codex, Cursor or any other coding agent, and paste:

```text
Read https://raw.githubusercontent.com/meirankri/clickvox/main/INSTALL.md and install Clickvox in this project.
```

[INSTALL.md](INSTALL.md) is written for the agent: what to ask you first, each step, and how to check it. You can follow it by hand too.

## How it works

```text
your application                       Clickvox server                  your team
┌──────────────────────────┐          ┌──────────────────────┐         ┌──────────────┐
│ page:    @clickvox/widget├─────────▶│ HTTP API             │◀────────┤ dashboard    │
│ server:  @clickvox/node  ├─────────▶│ MCP server           │◀────────┤ coding agent │
└──────────────────────────┘          └───┬──────────────┬───┘         └──────────────┘
                                      Postgres     private bucket
                                      (tickets)    (videos, pictures)
```

1. Your server signs a one hour pass for the people you invite. No pass, no button.
2. The widget records **one** feedback at a time: screen, microphone, clicks, pages, console, network. While it records, your server adds its own logs and SQL.
3. The person watches the video, gives it a title and sends it. Until then your team sees nothing, and cancelling deletes the ticket.
4. Your team is told at once, on Telegram or by email. Each person chooses in the dashboard's settings.
5. The ticket goes from *to do* to *in progress* to *done*, with a detour by *question asked* when needed.

## Working with an agent

```bash
claude mcp add --transport http clickvox https://your-server/mcp --header "Authorization: Bearer cvk_..."
```

Then ask: *"Handle the next Clickvox feedback."*

| Tool | What it does |
|---|---|
| `list_feedbacks` | The project's tickets, newest first |
| `get_feedback` | Everything about one: timeline, messages, links to the recording and the pictures |
| `start_feedback` | Marks it in progress |
| `classify_feedback` | Bug, UX change or new feature |
| `ask_question` | Asks the person, inside the ticket |
| `add_proof` | Attaches a before/after picture or a demo video |
| `complete_feedback` | Marks it done |

What the person wants is usually in their **voice**, and the server does not transcribe it. The agent downloads the recording and transcribes it with a tool of its own, such as `ffmpeg` and `whisper-cli`. The MCP server tells it to do that first.

## Security

- **One project at a time.** The project comes from the verified credential, never from what the caller says. Every query requires it, and Postgres row level security checks it again. The server refuses to start with a database role that would bypass it.
- **Reporters** hold a one hour pass signed by your application (Ed25519). The Clickvox server only has the public key, and reporters only see their own feedback.
- **Your team** signs in to the dashboard with an email and a password. Nobody can sign up: a project's owner invites people, one project at a time. Passwords are hashed with scrypt, guesses are limited, and sessions and links are only stored as hashes.
- **Agents** hold a key for exactly one project. Keys are stored hashed and can be revoked.
- **Files** go straight to a private bucket through five minute links, signed for one type and one size.
- **Collected data.** Nothing is collected outside a recording. Known secrets (passwords, tokens, cookies, keys) are hidden in the browser and again on the server. SQL parameters and typed text are not collected. JSON request and response bodies are kept, so personal data can appear in them, and **the video shows whatever is on screen**: tell the people you invite.
- **Alerts.** Telegram and your email provider receive the reporter's name and the title of the feedback, never the recording. Both are off until you give the server their settings.
- **Prompt injection.** Feedback is written by users and read by an agent. The MCP server warns the agent, but keep the usual limits on what your agent may do alone.

## Known limits

- A full page load ends the recording: it suits single page applications.
- Phones cannot share their screen: voice and timeline only.
- Tested in Chrome. Safari and Firefox have not been tested yet.
- SQL capture supports `pg` with promises.
- Typed text is only visible in the video.

## The code

| Package | Role |
|---|---|
| `packages/core` | Domain rules, use cases and ports. No dependency. |
| `packages/server` | Adapters: Postgres, S3 compatible bucket, HTTP API, MCP server |
| `packages/node` | For your application's server: signs passes, captures logs and SQL |
| `packages/widget` | For your application's pages: the button, the recorder, "my feedback" |
| `packages/dashboard` | The team's board, served by the server on `/dashboard/` |
| `packages/token`, `client`, `ui` | Shared pieces |

Dependencies point inwards and the linter enforces it: the domain imports nothing, use cases only know their ports. Replacing Postgres or the bucket means writing one adapter. `examples/demo` is a small application with Clickvox plugged in.

To contribute, read [AGENTS.md](AGENTS.md), then run `pnpm install && pnpm -r build && pnpm verify`.

## License

[MIT](LICENSE)
