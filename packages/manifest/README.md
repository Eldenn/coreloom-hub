# @coreloom-hub/manifest

What a Coreloom app publishes with each version so that the Hub can install it: a `coreloom.yaml` that
describes it, and the `compose.yaml` that runs it. The Hub knows nothing else, so a new app needs no
change in the Hub.

```yaml
schema: 1
id: coreloom-crew
name: Coreloom Crew
description:
  en: Tasks for people and their teams of agents.
  fr: Des tâches pour les personnes et leurs équipes d’agents.
version: 1.0.0
requires:
  coreloom-auth: ^1.0.0 # installed with the app if it is missing
resources: { memory: 512MB, disk: 2GB }
web: { service: web, port: 80 } # what answers at the address of the app
health: /health
auth: # when people sign in with Coreloom Auth
  callback: /auth/callback
  backchannelLogout: /auth/backchannel-logout
settings: # each one becomes ${KEY} in compose.yaml
  - { key: DB_PASSWORD, type: generated }
  - { key: APP_URL, type: derived, from: app.url }
  - key: API_KEY
    type: secret
    label: { en: API key, fr: Clé d’API }
    required: false
features: # each one starts the services that have it as a profile
  - { id: search, name: { en: Search, fr: Recherche }, memory: 1GB }
backup: { databases: [postgres], volumes: [uploads] } # saved before an update
```

| Setting | Who fills it |
| --- | --- |
| `generated` | The Hub, once, with a random secret |
| `derived` | The Hub: `app.url`, `auth.issuer`, `auth.client-id` or `auth.client-secret` |
| `text`, `secret` | The person who installs the app |

## What compose.yaml may hold

An app stays in its own place. It cannot see the folders, the network, the ports or the devices of the
machine, nor the volumes of another app. Images are named with their fingerprint, so that a version is
the same everywhere. `src/compose.ts` lists the options allowed: any other one is refused.

## Check an app

```bash
pnpm build
node packages/manifest/build/cli.js path/to/folder
```

It prints everything there is to fix, and fails if there is anything. It is meant for the CI of each
app, once the package is on npm.
