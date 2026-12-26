# Engine

Installs, starts, stops and uninstalls apps. It is the only part of the Hub with access to Docker, so
it runs in a container of its own, and does only what is listed here.

It listens on a file, `/run/engine/engine.sock`, in a volume that only the Hub shares. It trusts who
can reach that file: the Hub is the one that knows who is asking.

| Request | What it does |
| --- | --- |
| `GET /apps` | The installed apps, and whether they run |
| `POST /apps` | Installs one from `{ manifest, compose, settings, features }`. Answers one JSON object per line: `step`, `log`, then `done` or `error` |
| `POST /apps/:id/start`, `/stop` | Starts or stops one |
| `DELETE /apps/:id` | Uninstalls one. Keeps its data, unless the body is `{ "data": true }` |
| `POST /accounts/:command` | Asks Coreloom Auth to `declare` or `withdraw` an app, or to `save-person`. The body and the answer are its own |
| `GET /health` | Whether the engine answers |

It checks both files again with `packages/manifest`, refuses an app whose requirements are missing, and
does one thing at a time. An installation that fails leaves nothing behind, except data that was there
before it.

## One address, everywhere

Signing in needs `http://auth.coreloom.localhost` to lead to the same place from a browser and from the
container of an app. In a browser, it leads to this machine, where Traefik listens. In a container, it
would lead to the container itself. So Traefik joins the network of each app under the names of that
app, of those it requires, and of those that require it, on the same port as outside.

Apps do not see each other: only Traefik is in more than one network.

A new Traefik container has left those networks. The engine puts it back when it starts, which is why
`install.sh` and `coreloom hub start` restart it.
