import { type Manifest, parseManifest } from '../src/index.ts'

export const DIGEST = `sha256:${'a'.repeat(64)}`

export const MANIFEST = `
schema: 1
id: coreloom-crew
name: Coreloom Crew
description: { en: Tasks for people and agents., fr: Des tâches pour les personnes et les agents. }
version: 1.2.0
requires:
  coreloom-auth: ^1.0.0
resources: { memory: 512MB, disk: 2GB }
web: { service: web, port: 80 }
health: /health
auth:
  callback: /auth/callback
  backchannelLogout: /auth/backchannel-logout
settings:
  - { key: DB_PASSWORD, type: generated }
  - { key: APP_URL, type: derived, from: app.url }
  - { key: OIDC_CLIENT_SECRET, type: derived, from: auth.client-secret }
  - { key: API_KEY, type: secret, label: { en: API key, fr: Clé d’API }, required: false }
features:
  - { id: search, name: { en: Search, fr: Recherche }, memory: 1GB }
backup: { databases: [postgres], volumes: [uploads] }
`

export const COMPOSE = `
services:
  web:
    image: ghcr.io/eldenn/coreloom-crew:1.2.0@${DIGEST}
    environment:
      APP_URL: \${APP_URL}
      DATABASE_URL: postgres://crew:\${DB_PASSWORD}@postgres/crew
      OIDC_CLIENT_SECRET: \${OIDC_CLIENT_SECRET}
      API_KEY: \${API_KEY}
    volumes: [uploads:/data]
    depends_on:
      postgres: { condition: service_healthy }
  postgres:
    image: postgres@${DIGEST}
    environment: { POSTGRES_PASSWORD: "\${DB_PASSWORD}" }
    healthcheck:
      test: [CMD-SHELL, pg_isready -U $$POSTGRES_USER]
      interval: 5s
    volumes: [database:/var/lib/postgresql/data]
  search:
    image: search@${DIGEST}
    profiles: [search]
volumes:
  uploads:
  database: {}
`

/** A manifest with only what the calculation of dependencies reads. */
export function app(release: string, requires: Record<string, string> = {}): Manifest {
  const [id, version] = release.split(' ')
  const manifest = parseManifest(
    JSON.stringify({
      schema: 1,
      id: `coreloom-${id}`,
      name: id,
      description: { en: '-', fr: '-' },
      version,
      requires: Object.fromEntries(
        Object.entries(requires).map(([other, range]) => [`coreloom-${other}`, range]),
      ),
      resources: { memory: '1MB', disk: '1MB' },
      web: { service: 'web', port: 80 },
      health: '/health',
    }),
  )
  if (!manifest.ok) throw new Error(manifest.problems.join('\n'))
  return manifest.value
}
