import {
  AUTH_APP_ID,
  dependentsOf,
  type Manifest,
  parseCompose,
  parseManifest,
} from '@coreloom-hub/manifest'
import semver from 'semver'
import type { Config } from './config.ts'
import type { Docker } from './docker.ts'
import { waitUntilHealthy } from './health.ts'
import { hostOfApp, Network } from './network.ts'
import { Registry } from './registry.ts'
import { renderCompose, type Settings } from './render.ts'

export type Installation = {
  /** The text of coreloom.yaml and compose.yaml. Both are checked again here. */
  manifest: string
  compose: string
  settings: Settings
  /** The optional parts to start. */
  features: readonly string[]
}

export type Progress =
  | { type: 'step'; step: 'download' | 'create' | 'start' | 'check' }
  | { type: 'log'; line: string }

export type AppState = { id: string; version: string; running: boolean }

/** What Coreloom Auth can be asked: see hub/README.md in its repository. */
export const ACCOUNTS_COMMANDS = ['declare', 'withdraw', 'save-person'] as const
export type AccountsCommand = (typeof ACCOUNTS_COMMANDS)[number]

/** The request cannot be served as things are: nothing was changed. */
export class Refusal extends Error {}

const START_TIMEOUT_SECONDS = '300'
const LOG_TAIL = '40'

type Dependencies = { docker: Docker; config: Config; checkHealth?: typeof waitUntilHealthy }

/** Every operation the Hub can ask for. There is no other way to act on the machine. */
export class Engine {
  readonly #docker: Docker
  readonly #config: Config
  readonly #checkHealth: typeof waitUntilHealthy
  readonly #registry: Registry
  readonly #network: Network
  #last: Promise<unknown> = Promise.resolve()

  constructor({ docker, config, checkHealth = waitUntilHealthy }: Dependencies) {
    this.#docker = docker
    this.#config = config
    this.#checkHealth = checkHealth
    this.#registry = new Registry(config.dataFolder)
    this.#network = new Network(docker, config)
  }

  /** One operation at a time: two of them could undo each other's work. */
  #inTurn<Value>(operation: () => Promise<Value>): Promise<Value> {
    const turn = this.#last.then(operation)
    this.#last = turn.catch(() => {})
    return turn
  }

  #compose(id: string, args: readonly string[], options?: Parameters<Docker>[1]): Promise<string> {
    return this.#docker(['compose', '--project-name', id, ...args], options)
  }

  /** Repairs what a new Traefik container has lost. Runs when the engine starts. */
  reconcile(): Promise<void> {
    return this.#inTurn(async () => {
      const installed = await this.#registry.list()
      await this.#network.openAll(installed)
      await this.#network.connect(installed)
    })
  }

  list(): Promise<AppState[]> {
    return this.#inTurn(async () => {
      const running = new Set(
        (
          await this.#docker([
            ...['ps', '--filter', 'label=com.docker.compose.project'],
            ...['--format', '{{.Label "com.docker.compose.project"}}'],
          ])
        ).split('\n'),
      )
      const installed = await this.#registry.list()
      return installed.map(({ id, version }) => ({ id, version, running: running.has(id) }))
    })
  }

  install(request: Installation, report: (progress: Progress) => void): Promise<void> {
    return this.#inTurn(async () => {
      const { manifest, file } = await this.#prepare(request)
      const { id } = manifest
      const profiles = request.features.flatMap((feature) => ['--profile', feature])
      const secrets = Object.values(request.settings).filter((value) => value.length >= 8)
      const hide = (text: string) => secrets.reduce((it, one) => it.replaceAll(one, '•••'), text)
      const log = (line: string) => report({ type: 'log', line: hide(line) })
      const run = (args: readonly string[]) =>
        this.#compose(id, ['--file', '-', ...profiles, '--progress', 'plain', ...args], {
          input: file,
          onLine: log,
        })
      // Volumes left by a previous installation hold data: a failure must not take them away.
      const hadData = (await this.#volumesOf(id)) !== ''
      try {
        report({ type: 'step', step: 'download' })
        await run(['pull'])
        report({ type: 'step', step: 'create' })
        await run(['up', '--no-start'])
        // Before the app starts: it may need Coreloom Auth to do so.
        await this.#network.connect([...(await this.#registry.list()), manifest])
        report({ type: 'step', step: 'start' })
        await run(['up', '--detach', '--wait', '--wait-timeout', START_TIMEOUT_SECONDS])
        report({ type: 'step', step: 'check' })
        await this.#network.open(manifest)
        await this.#checkHealth({
          url: `http://traefik:${this.#config.port}${manifest.health}`,
          host: hostOfApp(id),
        })
        await this.#registry.add(id, request.manifest)
      } catch (error) {
        // Why an app did not start is in what it wrote, which is about to go.
        const written = await this.#compose(id, ['logs', '--no-color', '--tail', LOG_TAIL]).catch(
          () => '',
        )
        for (const line of written.split('\n').filter(Boolean)) log(line)
        await this.#erase(id, { data: !hadData }).catch((left: unknown) => {
          log(`Something was left behind. ${left}`)
        })
        throw new Error(hide(error instanceof Error ? error.message : String(error)))
      }
    })
  }

  start(id: string): Promise<void> {
    return this.#inTurn(async () => {
      await this.#find(id)
      await this.#compose(id, ['start', '--wait', '--wait-timeout', START_TIMEOUT_SECONDS])
    })
  }

  stop(id: string): Promise<void> {
    return this.#inTurn(async () => {
      await this.#find(id)
      await this.#compose(id, ['stop'])
    })
  }

  /** Keeps the data of the app, unless `data` says to erase it too. */
  uninstall(id: string, { data }: { data: boolean }): Promise<void> {
    return this.#inTurn(async () => {
      await this.#find(id)
      const dependents = dependentsOf(await this.#registry.list(), id)
      if (dependents.length > 0) {
        throw new Refusal(`${id} is required by ${dependents.map((app) => app.id).join(', ')}`)
      }
      await this.#erase(id, { data })
      await this.#registry.remove(id)
    })
  }

  /** Both ways through pipes: secrets would show up in the arguments of a command. */
  accounts(command: AccountsCommand, input: object): Promise<unknown> {
    return this.#inTurn(async () => {
      await this.#find(AUTH_APP_ID)
      const container = `${AUTH_APP_ID}-accounts-1`
      const answer = await this.#docker(
        ['exec', '--interactive', container, 'coreloom-accounts', command],
        { input: JSON.stringify(input) },
      )
      return JSON.parse(answer)
    })
  }

  async #find(id: string): Promise<Manifest> {
    const app = (await this.#registry.list()).find((candidate) => candidate.id === id)
    if (!app) throw new Refusal(`${id} is not installed`)
    return app
  }

  /** Checks everything that can be before Docker is asked for anything. */
  async #prepare({ manifest: source, compose, settings, features }: Installation) {
    const manifest = parseManifest(source)
    if (!manifest.ok) throw new Refusal(`coreloom.yaml: ${manifest.problems.join('; ')}`)
    const checked = parseCompose(compose, manifest.value)
    if (!checked.ok) throw new Refusal(`compose.yaml: ${checked.problems.join('; ')}`)

    const { id, requires } = manifest.value
    const installed = new Map((await this.#registry.list()).map((app) => [app.id, app.version]))
    if (installed.has(id)) throw new Refusal(`${id} is already installed`)
    for (const [required, range] of Object.entries(requires)) {
      const version = installed.get(required)
      if (version === undefined || !semver.satisfies(version, range)) {
        throw new Refusal(`${id} needs ${required} ${range} first`)
      }
    }
    const known = new Set(manifest.value.features.map((feature) => feature.id))
    const unknown = features.find((feature) => !known.has(feature))
    if (unknown !== undefined) throw new Refusal(`${id} has no feature called ${unknown}`)
    const missing = manifest.value.settings.find(({ key }) => !Object.hasOwn(settings, key))
    if (missing) throw new Refusal(`the setting ${missing.key} has no value`)

    return { manifest: manifest.value, file: renderCompose(id, checked.value, settings) }
  }

  #volumesOf(id: string): Promise<string> {
    return this.#docker([
      ...['volume', 'ls', '--quiet', '--filter', `label=com.docker.compose.project=${id}`],
    ])
  }

  async #erase(id: string, { data }: { data: boolean }): Promise<void> {
    await this.#network.close(id)
    // A network cannot be removed while Traefik is in it.
    await this.#network.disconnect(id)
    await this.#compose(id, ['down', '--remove-orphans', ...(data ? ['--volumes'] : [])])
  }
}
