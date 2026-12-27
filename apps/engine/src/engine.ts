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
import { Copies, Journal } from './updates.ts'

export type Installation = {
  /** The text of coreloom.yaml and compose.yaml. Both are checked again here. */
  manifest: string
  compose: string
  settings: Settings
  /** The optional parts to start. */
  features: readonly string[]
}

export type Progress =
  | { type: 'step'; step: 'download' | 'backup' | 'create' | 'start' | 'check' | 'restore' }
  | { type: 'log'; line: string }

export type AppState = {
  id: string
  version: string
  running: boolean
  /** The version to put back, when an update is not finished. */
  previous: string | null
}
type Report = (progress: Progress) => void
/** What an installation, an update and a return have in common. */
type Work = {
  manifest: Manifest
  source: string
  log: (line: string) => void
  /** Takes the secrets out of a text. */
  hide: (text: string) => string
  run: (args: readonly string[]) => Promise<string>
}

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
  readonly #journal: Journal
  readonly #copies: Copies
  #last: Promise<unknown> = Promise.resolve()

  constructor({ docker, config, checkHealth = waitUntilHealthy }: Dependencies) {
    this.#docker = docker
    this.#config = config
    this.#checkHealth = checkHealth
    this.#registry = new Registry(config.dataFolder)
    this.#network = new Network(docker, config)
    this.#journal = new Journal(config.dataFolder)
    this.#copies = new Copies(docker)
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
      if (Object.keys(await this.#journal.read()).length === 0) await this.#copies.remove()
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
      const unfinished = await this.#journal.read()
      return installed.map(({ id, version }) => ({
        ...{ id, version, running: running.has(id) },
        previous: unfinished[id]?.previous ?? null,
      }))
    })
  }

  install(request: Installation, report: Report): Promise<void> {
    return this.#inTurn(async () => {
      const work = await this.#prepare(request, report)
      const { id } = work.manifest
      if (await this.#installed(id)) throw new Refusal(`${id} is already installed`)
      // Volumes left by a previous installation hold data: a failure must not take them away.
      const hadData = (await this.#volumesOf(id)) !== ''
      try {
        report({ type: 'step', step: 'download' })
        await work.run(['pull'])
        await this.#launch(work, report)
      } catch (error) {
        await this.#explain(work)
        await this.#erase(id, { data: !hadData }).catch((left: unknown) => {
          work.log(`Something was left behind. ${left}`)
        })
        throw this.#failure(work, error)
      }
    })
  }

  /**
   * Replaces an app with a newer version of itself, after copying its data. It stays unfinished until
   * `finish` or `restore`: when it fails, or when another app that changes with it does, the one who
   * asked puts everything back. The versions of the other apps are up to that one too: they may not
   * suit each other before the last one has changed.
   */
  update(request: Installation, report: Report): Promise<void> {
    return this.#inTurn(async () => {
      const work = await this.#prepare(request, report)
      const { id, version } = work.manifest
      const current = await this.#find(id)
      if (!semver.gt(version, current.version)) {
        throw new Refusal(`${id} ${current.version} cannot be updated to ${version}`)
      }
      await this.#refuseUnfinished(id)
      try {
        // While the app still runs: people wait for the rest only.
        report({ type: 'step', step: 'download' })
        await work.run(['pull'])
        await this.#journal.write(id, { previous: current.version, copied: false })
        report({ type: 'step', step: 'backup' })
        await this.#compose(id, ['stop'])
        await this.#copies.make(id)
        await this.#journal.write(id, { previous: current.version, copied: true })
        await this.#launch(work, report)
      } catch (error) {
        await this.#explain(work)
        throw this.#failure(work, error)
      }
    })
  }

  /** Puts back the version, and the data, that an unfinished update found. */
  restore(request: Installation, report: Report): Promise<void> {
    return this.#inTurn(async () => {
      const work = await this.#prepare(request, report, { checkRequirements: false })
      const { id, version } = work.manifest
      const entry = (await this.#journal.read())[id]
      if (entry?.previous !== version) throw new Refusal(`${id} has no update to undo`)
      report({ type: 'step', step: 'restore' })
      try {
        await this.#compose(id, ['stop'])
        if (entry.copied) await this.#copies.putBack(id)
        await this.#launch(work, () => {})
        if (entry.copied) await this.#copies.removeNew(id)
        await this.#journal.remove(id)
      } catch (error) {
        await this.#explain(work)
        throw this.#failure(work, error)
      }
      await this.#copies.remove(id).catch((left: unknown) => {
        work.log(`Something was left behind. ${left}`)
      })
    })
  }

  /** Keeps every update that is not finished. There is no way back after that. */
  finish(): Promise<void> {
    return this.#inTurn(async () => {
      await this.#journal.clear()
      // What stays is removed when the engine starts again.
      await this.#copies.remove().catch(() => {})
    })
  }

  start(id: string): Promise<void> {
    return this.#inTurn(async () => {
      await this.#find(id)
      // It would run on data that is about to be replaced.
      await this.#refuseUnfinished(id)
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
      // Data that a failed update left half-way is not worth keeping: it has to be put back first.
      if (!data) await this.#refuseUnfinished(id)
      await this.#erase(id, { data })
      await this.#registry.remove(id)
      await this.#journal.remove(id)
      await this.#copies.remove(id)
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

  async #installed(id: string): Promise<Manifest | undefined> {
    return (await this.#registry.list()).find((candidate) => candidate.id === id)
  }

  async #find(id: string): Promise<Manifest> {
    const app = await this.#installed(id)
    if (!app) throw new Refusal(`${id} is not installed`)
    return app
  }

  async #refuseUnfinished(id: string): Promise<void> {
    if ((await this.#journal.read())[id]) throw new Refusal(`the update of ${id} is not finished`)
  }

  /** Creates the containers, starts them, and waits until the app answers at its address. */
  async #launch({ manifest, source, run }: Work, report: Report): Promise<void> {
    const { id } = manifest
    report({ type: 'step', step: 'create' })
    await run(['up', '--no-start', '--remove-orphans'])
    // Before the app starts: it may need Coreloom Auth to do so.
    const others = (await this.#registry.list()).filter((app) => app.id !== id)
    await this.#network.connect([...others, manifest])
    report({ type: 'step', step: 'start' })
    await run(['up', '--detach', '--wait', '--wait-timeout', START_TIMEOUT_SECONDS])
    report({ type: 'step', step: 'check' })
    await this.#network.open(manifest)
    await this.#checkHealth({
      url: `http://traefik:${this.#config.port}${manifest.health}`,
      host: hostOfApp(id),
    })
    await this.#registry.add(id, source)
  }

  /** Why an app did not start is in what it wrote, which is about to go. */
  async #explain({ manifest, log }: Work): Promise<void> {
    const written = await this.#compose(manifest.id, [
      ...['logs', '--no-color', '--tail', LOG_TAIL],
    ]).catch(() => '')
    for (const line of written.split('\n').filter(Boolean)) log(line)
  }

  #failure({ hide }: Work, error: unknown): Error {
    return new Error(hide(error instanceof Error ? error.message : String(error)))
  }

  /** Checks everything that can be before Docker is asked for anything. */
  async #prepare(
    { manifest: source, compose, settings, features }: Installation,
    report: Report,
    { checkRequirements = true } = {},
  ): Promise<Work> {
    const manifest = parseManifest(source)
    if (!manifest.ok) throw new Refusal(`coreloom.yaml: ${manifest.problems.join('; ')}`)
    const checked = parseCompose(compose, manifest.value)
    if (!checked.ok) throw new Refusal(`compose.yaml: ${checked.problems.join('; ')}`)

    const { id, requires } = manifest.value
    const installed = new Map((await this.#registry.list()).map((app) => [app.id, app.version]))
    for (const [required, range] of checkRequirements ? Object.entries(requires) : []) {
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

    const file = renderCompose(id, checked.value, settings)
    const profiles = features.flatMap((feature) => ['--profile', feature])
    const secrets = Object.values(settings).filter((value) => value.length >= 8)
    const hide = (text: string) => secrets.reduce((it, one) => it.replaceAll(one, '•••'), text)
    const log = (line: string) => report({ type: 'log', line: hide(line) })
    const run = (args: readonly string[]) =>
      this.#compose(id, ['--file', '-', ...profiles, '--progress', 'plain', ...args], {
        input: file,
        onLine: log,
      })
    return { ...{ manifest: manifest.value, source }, ...{ log, hide, run } }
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
