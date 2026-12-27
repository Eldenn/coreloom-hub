# AGENTS.md

How to work on Coreloom Hub, for coding agents and people.

## What this is

The Hub installs the Coreloom apps on a machine that runs Docker, connects them to Coreloom Auth, and
updates them. It is one image: an AdonisJS API that also serves a React web app, behind Traefik.

## Map

| Path | What | State |
| --- | --- | --- |
| `install/` | The installer, what it starts, and the `coreloom` command | here |
| `apps/api` | AdonisJS 7: who may enter, catalog, plans, settings (SQLite) | here |
| `apps/web` | Vite, React, TanStack and Coreloom UI | here |
| `packages/manifest` | What an app says about itself, and how dependencies are worked out | here |
| `apps/engine` | Installs the apps: the only part that talks to Docker | here |
| `catalog/` | The published versions of each app, shipped in the Hub's image | here |

## Rules

- Write code, comments, messages and commits in English, whatever the conversation's language.
- Pin exact versions everywhere: no `latest`, `^` or `~`.
- TypeScript is `strict`: no `any`, no `@ts-ignore`, no `!`, and no `as` to silence the compiler.
- Use named exports, except where a framework requires a default one.
- In `apps/api`, name files in kebab-case, and organize `app/` by domain, then by type:
  `app/health/controllers/health-controller.ts`. What several domains share goes in `app/shared/`.
- Build interfaces with [Coreloom UI](https://github.com/Eldenn/coreloom-ui), and give every new
  string in English and French. `apps/web/src/components/ui` comes from there: change it there first.
  `src/lib/i18n.tsx` is cut down to the texts these components read.
- In `apps/api`, import a class that is injected as a value, not with `import type`.
- Write the scripts of `install/` for any POSIX shell: people run them on machines we never see.
- Comment only to explain why.

## Security

- Docker gives full power over the machine. Only `apps/engine` may reach it: never mount its socket
  in the Hub or in Traefik.
- `packages/manifest/src/compose.ts` lists what an app may ask Docker, and refuses the rest. Add an
  option there only when an app needs it and it cannot reach the machine or another app.
- Give Docker what `parseCompose` returns, never the text it was read from, and on its standard input:
  with the settings in it, it must never be written on the disk.
- One account manages the Hub, known by its id at Coreloom Auth, never by its email. A code from the
  terminal must always work too: it is what repairs Coreloom Auth.
- Every address of the API but `/health` and `/session` needs a session. An installed app is on the
  same site as the Hub: keep `SameOriginMiddleware` on everything that changes something.
- The secrets of an app live as long as its data. Losing them locks the app out of it.
- An update copies the data of an app before it touches it, and `apps/engine/src/updates.ts` keeps on
  the disk what is not finished: nothing may erase a copy while its app is in that list.
- Settings are never dropped from `AppRecords`, even when a new version does not use them: the version
  before may be put back.
- On a PC, publish ports on `127.0.0.1` only.
- An update never replaces the key in `~/.coreloom/hub/.env`: what it encrypts would be lost.
- Never commit a secret or a `.env` file, and never write a secret in a log.

## Git

- Work on a branch, one subject per pull request, and never push to `main`.
- Write Conventional Commits: `type(scope): summary`.
- Never rewrite pushed history.
- Add a changeset to every pull request: see `.changeset/README.md`. Never raise a version by hand.

## Before a pull request

```bash
pnpm lint && pnpm check-types && pnpm test && pnpm build
```

When `install/`, `scripts/` or the `Dockerfile` changes, also run `pnpm test:install`.
