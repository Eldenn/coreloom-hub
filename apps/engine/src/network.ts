// How apps reach each other. Each one has a network of its own, which Traefik joins under the names
// of the apps it may talk to. `auth.coreloom.localhost` then leads to the same place from a browser
// and from a container, where a name in .localhost would otherwise be the container itself.
import { readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import {
  AUTH_APP_ID,
  dependentsOf,
  inOrder,
  type Manifest,
  subdomainOf,
} from '@coreloom-hub/manifest'
import { z } from 'zod'
import { type Config, HUB_HOST, HUB_PROJECT, hostOf } from './config.ts'
import type { Docker } from './docker.ts'
import { writeWhole } from './registry.ts'

const networksSchema = z.record(
  z.string(),
  z.object({ Aliases: z.array(z.string()).nullable().optional() }),
)

export function hostOfApp(id: string): string {
  return hostOf(subdomainOf(id))
}

/**
 * The app itself, those it requires, and those that require it: Coreloom Auth calls the apps back
 * to close their sessions. It does so with the Hub too, where people also sign in.
 */
export function namesFor(app: Manifest, installed: readonly Manifest[]): string[] {
  const byId = new Map(installed.map((other) => [other.id, other]))
  const required = new Set([app.id])
  // A Set also visits what is added to it on the way.
  for (const id of required) {
    for (const other of Object.keys(byId.get(id)?.requires ?? app.requires)) required.add(other)
  }
  const linked = [...required, ...dependentsOf(installed, app.id).map(({ id }) => id)]
  return [...linked.map(hostOfApp), ...(app.id === AUTH_APP_ID ? [HUB_HOST] : [])].sort()
}

function route(name: string, host: string, url: string): string {
  // JSON is YAML: no value can break out of its quotes.
  return JSON.stringify({
    http: {
      routers: { [name]: { rule: `Host(\`${host}\`)`, service: name } },
      services: { [name]: { loadBalancer: { servers: [{ url }] } } },
    },
  })
}

export class Network {
  readonly #docker: Docker
  readonly #config: Config

  constructor(docker: Docker, config: Config) {
    this.#docker = docker
    this.#config = config
  }

  #routeFile(name: string): string {
    return path.join(this.#config.routesFolder, `${name}.yaml`)
  }

  /** The container of Traefik, or nothing while the Hub itself is starting. */
  async #traefik(): Promise<string | undefined> {
    const label = 'label=com.docker.compose'
    const answer = await this.#docker([
      ...['ps', '--all', '--quiet', '--no-trunc'],
      ...['--filter', `${label}.project=${HUB_PROJECT}`],
      ...['--filter', `${label}.service=traefik`],
    ])
    return answer.split('\n')[0] || undefined
  }

  /** Brings Traefik in line with the installed apps. Changes nothing that is already right. */
  async connect(installed: readonly Manifest[]): Promise<void> {
    const traefik = await this.#traefik()
    if (traefik === undefined) return
    const answer = await this.#docker([
      ...['inspect', '--format', '{{json .NetworkSettings.Networks}}', traefik],
    ])
    const current = networksSchema.parse(JSON.parse(answer))
    for (const app of inOrder(installed)) {
      const network = `${app.id}_default`
      const names = namesFor(app, installed)
      const known = current[network]?.Aliases ?? []
      if (names.every((name) => known.includes(name))) continue
      // Docker only takes the names of a container when it joins.
      if (current[network]) await this.#docker(['network', 'disconnect', network, traefik])
      const aliases = names.flatMap((name) => ['--alias', name])
      await this.#docker(['network', 'connect', ...aliases, network, traefik])
    }
  }

  async disconnect(id: string): Promise<void> {
    const traefik = await this.#traefik()
    if (traefik === undefined) return
    // It may never have joined, when an installation failed early.
    await this.#docker(['network', 'disconnect', `${id}_default`, traefik]).catch(() => {})
  }

  async open(app: Manifest): Promise<void> {
    const url = `http://${app.id}-${app.web.service}-1:${app.web.port}`
    await writeWhole(this.#routeFile(app.id), route(app.id, hostOfApp(app.id), url))
  }

  async close(id: string): Promise<void> {
    await rm(this.#routeFile(id), { force: true })
  }

  /** Writes every route again, and drops the ones of apps that are gone. */
  async openAll(installed: readonly Manifest[]): Promise<void> {
    await writeWhole(this.#routeFile('hub'), route('hub', HUB_HOST, 'http://hub:3333'))
    for (const app of installed) await this.open(app)
    const kept = new Set(['hub.yaml', ...installed.map(({ id }) => `${id}.yaml`)])
    for (const file of await readdir(this.#config.routesFolder)) {
      if (!kept.has(file)) await rm(path.join(this.#config.routesFolder, file))
    }
  }
}
