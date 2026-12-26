# Coreloom Hub

Installs, connects and updates the Coreloom apps on a machine that runs Docker. You choose an app,
and the Hub adds the ones it depends on.

**Status: in progress.** The Hub installs, starts, stops and uninstalls the apps of its
[catalog](catalog/README.md): Coreloom Auth for now. Updating them comes next.

## Install

On Linux or in WSL2, with Docker 28.0.0 and Compose
2.33.1, or later:

```bash
curl -fsSL https://github.com/Eldenn/coreloom-hub/releases/latest/download/install.sh | sh
```

Then open http://hub.coreloom.localhost, with the code shown in the terminal. It works once, for 15
minutes, and opens the Hub for 12 hours. Only this machine can reach it.

Once [Coreloom Auth](https://github.com/Eldenn/coreloom-auth) is installed, alone or with the first
app that needs it, the Hub creates your account. It opens the Hub and your apps, and it is the only
one that can manage the Hub. The code stays as a way in when you forget the password, or when Coreloom
Auth does not run.

If port 80 is taken, put `HUB_HTTP_PORT=8080` before `sh`, and add `:8080` to the address. The port
cannot change once apps are installed: they know their addresses with it.

Run the same line again to update. The Hub keeps its files in `~/.coreloom/hub`: its `.env` holds the
key that encrypts what the Hub stores, so keep it.

| Command | What it does |
| --- | --- |
| `coreloom hub status` | Shows whether the Hub runs |
| `coreloom hub unlock` | Gives a new code |
| `coreloom hub start`, `stop` | Starts or stops the Hub, not the installed apps |
| `coreloom hub logs` | Follows its logs |
| `coreloom hub uninstall` | Removes it, and keeps its settings. Refuses while apps are installed |

## Develop

Needs Node 26.3.0 and pnpm 11.5.2 (`mise install` brings both).

```bash
pnpm install
cp apps/api/.env.example apps/api/.env && (cd apps/api && node ace generate:key)
pnpm build           # the packages the API needs
pnpm dev             # http://localhost:5176
```

Without the engine, the pages say that it does not answer. To see the whole Hub with a small app to
install, use `KEEP=1 pnpm test:install`.

| Command | What it does |
| --- | --- |
| `pnpm lint`, `pnpm check-types`, `pnpm test`, `pnpm build` | The usual checks |
| `pnpm test:install` | Builds the images, then installs, updates, stops and uninstalls the Hub on this machine, with small apps that sign people in with each other, in a temporary folder and on port 8480 |
| `KEEP=1 pnpm test:install`, then `HUB_URL=http://hub.coreloom.localhost:8480 pnpm test:e2e` | The web app in a browser, on an installed Hub |

## Release

Open the "Release" workflow in the Actions of GitHub, choose "Run workflow" on `main`, and give the
version. It runs the whole CI, publishes both images on GitHub's registry, and a release whose
installer is tied to those exact images. Both images must be public.

## License

[MIT](LICENSE)
