# AGENTS.md

How to work on Coreloom Hub, for coding agents and people.

## What this is

The Hub installs the Coreloom apps on a machine that runs Docker, connects them to Coreloom Auth, and
updates them. It is one image: an AdonisJS API that also serves a React web app, behind Traefik.

## Map

| Path | What | State |
| --- | --- | --- |
| `install/` | The installer, what it starts, and the `coreloom` command | here |
| `apps/api` | AdonisJS 7: catalog, plans, settings | started |
| `apps/web` | Vite, React, TanStack and Coreloom UI | started |
| `packages/manifest` | What an app says about itself, and how dependencies are worked out | here |
| `apps/engine` | Installs the apps: the only part that talks to Docker | here |
| `catalog/` | The published versions of each app | planned |

## Rules

- Write code, comments, messages and commits in English, whatever the conversation's language.
- Pin exact versions everywhere: no `latest`, `^` or `~`.
- TypeScript is `strict`: no `any`, no `@ts-ignore`, no `!`, and no `as` to silence the compiler.
- Use named exports, except where a framework requires a default one.
- In `apps/api`, name files in kebab-case, and organize `app/` by domain, then by type:
  `app/health/controllers/health-controller.ts`. What several domains share goes in `app/shared/`.
- Build interfaces with [Coreloom UI](https://github.com/Eldenn/coreloom-ui), and give every new
  string in English and French. `apps/web/src/components/ui` comes from there: change it there first.
- Write the scripts of `install/` for any POSIX shell: people run them on machines we never see.
- Comment only to explain why.

## Security

- Docker gives full power over the machine. Only `apps/engine` may reach it: never mount its socket
  in the Hub or in Traefik.
- `packages/manifest/src/compose.ts` lists what an app may ask Docker, and refuses the rest. Add an
  option there only when an app needs it and it cannot reach the machine or another app.
- Give Docker what `parseCompose` returns, never the text it was read from, and on its standard input:
  with the settings in it, it must never be written on the disk.
- Nothing that acts on the machine may be reachable before the Hub knows who is asking.
- On a PC, publish ports on `127.0.0.1` only.
- An update never replaces the key in `~/.coreloom/hub/.env`: what it encrypts would be lost.
- Never commit a secret or a `.env` file, and never write a secret in a log.

## Git

- Work on a branch, one subject per pull request, and never push to `main`.
- Write Conventional Commits: `type(scope): summary`.
- Never rewrite pushed history.

## Before a pull request

```bash
pnpm lint && pnpm check-types && pnpm test && pnpm build
```

When `install/`, `scripts/` or the `Dockerfile` changes, also run `pnpm test:install`.
