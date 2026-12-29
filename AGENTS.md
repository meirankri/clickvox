# Working on Clickvox

To install Clickvox in another application, read [INSTALL.md](INSTALL.md) instead.

- `pnpm install && pnpm -r build`, then `pnpm verify` (types, lint, tests) before every commit.
- Never use `any`. Reuse what exists before writing something new.
- Dependencies point inwards: `core/domain` imports nothing, `core/application` only knows the domain and its ports, adapters live in `server`. The linter enforces it.
- **Isolation between projects comes first.** A `ProjectScope` is only built by `authenticate()`, from a verified credential. Every port takes one, and no route or MCP tool accepts a project as a trusted input. A change to access needs a test in `packages/server/tests` showing that another project gets nothing.
- Everything collected goes through `redactEvent`, in the browser and on the server.
- No AI inside: transcription and analysis belong to the agent that connects.
- The interface is in French, the code and the documentation in English.
