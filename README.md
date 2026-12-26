# Coreloom Hub

Installs, connects and updates the Coreloom apps on a machine that runs Docker. You choose an app,
and the Hub adds the ones it depends on.

**Status: foundation.** The Hub installs itself and opens on an empty page. What an app must publish
to be installed is settled, in [`packages/manifest`](packages/manifest/README.md); installing it comes
next.

## Install

There is no release yet. Once there is one, on Linux or in WSL2, with Docker and its Compose plugin:

```bash
curl -fsSL https://github.com/Eldenn/coreloom-hub/releases/latest/download/install.sh | sh
```

Then open http://hub.coreloom.localhost. Only this machine can. If port 80 is taken, put
`HUB_HTTP_PORT=8080` before `sh`, and add `:8080` to the address.

Run the same line again to update. The Hub keeps its files in `~/.coreloom/hub`: its `.env` holds the
key that encrypts what the Hub stores, so keep it.

| Command | What it does |
| --- | --- |
| `coreloom hub status` | Shows whether the Hub runs |
| `coreloom hub start`, `stop` | Starts or stops the Hub, not the installed apps |
| `coreloom hub logs` | Follows its logs |
| `coreloom hub uninstall` | Removes it, and keeps its settings |

## Develop

Needs Node 26.3.0 and pnpm 11.5.2 (`mise install` brings both).

```bash
pnpm install
cp apps/api/.env.example apps/api/.env && (cd apps/api && node ace generate:key)
pnpm dev             # http://localhost:5176
```

| Command | What it does |
| --- | --- |
| `pnpm lint`, `pnpm check-types`, `pnpm test`, `pnpm build` | The usual checks |
| `pnpm test:install` | Builds the image, then installs, updates, stops and uninstalls the Hub on this machine, in a temporary folder and on port 8480 |
| `KEEP=1 pnpm test:install`, then `HUB_URL=http://hub.coreloom.localhost:8480 pnpm test:e2e` | The web app in a browser, on an installed Hub |

## Release

Push a tag such as `v0.1.0`. The workflow publishes the image on GitHub's registry and a release
whose installer is tied to that exact image.

## License

[MIT](LICENSE)
