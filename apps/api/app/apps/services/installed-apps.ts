import { setTimeout as sleep } from 'node:timers/promises'
import {
  AUTH_APP_ID,
  dependentsOf,
  inOrder,
  type Manifest,
  type Plan,
  planInstall,
  unusedWithout,
} from '@coreloom-hub/manifest'
import type { AppRecord, AppRecords, Settings } from '#app/apps/services/app-records'
import type { Catalog } from '#app/apps/services/catalog'
import { resolveSettings, urlOf } from '#app/apps/services/settings'
import type {
  EngineApp,
  EngineClient,
  EngineStage,
  Watcher,
} from '#app/shared/engine/engine-client'
import { Refusal } from '#app/shared/exceptions/refusal'

const LOG_LINES = 500
/** Docker starts a lost engine again within seconds, and a machine takes a little longer. */
const ENGINE_TRIES = 30
const ENGINE_PAUSE = 2000

type Named = { id: string; name: string }
const named = ({ id, name }: Manifest): Named => ({ id, name })

/** What the person chose for each app of a plan. */
export type Choices = Record<string, { settings?: Settings; features?: string[] }>

export type InstallationState = {
  app: Named & { url: string }
  action: 'install' | 'update'
  status: 'running' | 'done' | 'failed'
  error: string | null
  apps: (Named & {
    version: string
    /** The version it replaces. */
    from: string | null
    status: 'waiting' | 'running' | 'done' | 'failed' | 'removed' | 'restored'
    stage: EngineStage | null
  })[]
  /** The last lines. `id` goes on growing, so that a page knows which ones it has. */
  log: { id: number; app: string; line: string }[]
}

type Step = {
  manifest: Manifest
  /** The version it replaces, when it is there already. */
  from: Manifest | undefined
  /** What was known of it, when it is there or its data was kept. */
  before: AppRecord | undefined
  features: string[]
  settings: Settings
}

type Dependencies = {
  catalog: Catalog
  engine: EngineClient
  records: AppRecords
  port: number
  /** For what happens after the person was answered. */
  onError: (error: unknown) => void
  /** Every account is gone, the one of the administrator included. */
  onAccountsErased: () => void
}

const SILENT: Watcher = { onStage: () => {}, onLine: () => {} }

/** Shows what the engine says of an app on the page of the installation. */
function watcherOf(state: InstallationState) {
  return (app: InstallationState['apps'][number]): Watcher => ({
    onStage: (stage) => {
      app.stage = stage
      app.status = 'running'
    },
    onLine: (line) => {
      state.log.push({ id: (state.log.at(-1)?.id ?? 0) + 1, app: app.name, line })
      if (state.log.length > LOG_LINES) state.log.shift()
    },
  })
}

/** The apps of this machine: what is there, and what can be done with them. */
export class InstalledApps {
  readonly #catalog: Catalog
  readonly #engine: EngineClient
  readonly #records: AppRecords
  readonly #port: number
  readonly #onError: (error: unknown) => void
  readonly #onAccountsErased: () => void
  #busy = false
  #installation: InstallationState | null = null

  constructor({ catalog, engine, records, port, onError, onAccountsErased }: Dependencies) {
    this.#catalog = catalog
    this.#engine = engine
    this.#records = records
    this.#port = port
    this.#onError = onError
    this.#onAccountsErased = onAccountsErased
  }

  /** The installation in progress, or the last one. */
  get installation(): InstallationState | null {
    return this.#installation
  }

  async #present(): Promise<(Pick<EngineApp, 'running' | 'previous'> & { manifest: Manifest })[]> {
    const apps = await this.#engine.list()
    return apps.map(({ id, version, running, previous }) => ({
      manifest: this.#catalog.manifest(id, version),
      ...{ running, previous },
    }))
  }

  async #manifests(): Promise<Manifest[]> {
    return (await this.#present()).map(({ manifest }) => manifest)
  }

  #offered(id: string): Manifest {
    const app = this.#catalog.latest(id)
    if (!app) throw new Refusal('unknown-app', `${id} is not in the catalog`)
    return app
  }

  /** The newest version an installed app can have, with the others as they are or updated too. */
  #updateOf(id: string, manifests: Manifest[]): string | null {
    const plan = planInstall(this.#catalog.manifests, manifests, { id })
    return (plan.ok && plan.steps.find(({ to }) => to.id === id)?.to.version) || null
  }

  /** Every app of the catalog, and how it is on this machine. */
  async list() {
    const present = await this.#present()
    const manifests = present.map(({ manifest }) => manifest)
    const requested = this.#records.requested()
    const describe = ({ id, name, description, version, requires, resources }: Manifest) => {
      const state = present.find(({ manifest }) => manifest.id === id)
      return {
        ...{ id, name, description, version, resources },
        requires: Object.keys(requires).map((it) => named(this.#offered(it))),
        installed: state
          ? {
              version: state.manifest.version,
              running: state.running,
              update: this.#updateOf(id, manifests),
              unfinished: state.previous !== null,
              url: urlOf(id, this.#port),
              requiredBy: dependentsOf(manifests, id).map(named),
              unusedWithout: unusedWithout(manifests, requested, id).map(named),
            }
          : null,
      }
    }
    return this.#catalog.offered().map(describe)
  }

  async #plan(id: string): Promise<Plan> {
    this.#offered(id)
    return planInstall(this.#catalog.manifests, await this.#manifests(), { id })
  }

  /** What installing an app would do. Nothing is done. */
  async plan(id: string) {
    const plan = await this.#plan(id)
    if (!plan.ok) {
      const { requirements } = plan.conflict
      return {
        status: 'conflict' as const,
        app: named(this.#offered(plan.conflict.id)),
        requirements: requirements.map(({ by, range }) => ({ ...named(this.#offered(by)), range })),
      }
    }
    if (!plan.steps.some(({ to }) => to.id === id)) return { status: 'installed' as const }
    const apps = await Promise.all(
      plan.steps.map(async (step) => {
        const { to } = step
        const from = step.action === 'update' ? step.from : undefined
        // What was already answered is not asked again.
        const known = from ? await this.#records.find(to.id) : undefined
        return {
          ...named(to),
          ...{ version: to.version, from: from?.version ?? null, resources: to.resources },
          features: from ? [] : to.features,
          settings: to.settings.flatMap((setting) =>
            (setting.type === 'text' || setting.type === 'secret') &&
            known?.settings[setting.key] === undefined
              ? [setting]
              : [],
          ),
        }
      }),
    )
    return { status: 'ready' as const, apps }
  }

  /** Two things at once could undo each other. */
  async #alone<Value>(work: () => Promise<Value>): Promise<Value> {
    this.#take()
    try {
      return await work()
    } finally {
      this.#busy = false
    }
  }

  #take(): void {
    if (this.#busy) throw new Refusal('busy', 'Another change is in progress')
    this.#busy = true
  }

  /** Finishing an update finishes them all: one that failed must be undone before another begins. */
  async #refuseUnfinished(): Promise<void> {
    if ((await this.#engine.list()).some(({ previous }) => previous !== null)) {
      throw new Refusal('unfinished', 'An update was interrupted')
    }
  }

  /**
   * Installs an app or updates it, with the ones it needs. Answers once it has begun: `installation`
   * tells the rest.
   */
  async install(id: string, choices: Choices): Promise<void> {
    this.#take()
    try {
      await this.#refuseUnfinished()
      const plan = await this.#plan(id)
      if (!plan.ok || !plan.steps.some(({ to }) => to.id === id))
        throw new Refusal('not-ready', `${id} cannot be installed as things are`)

      const steps = await Promise.all(
        plan.steps.map(async (step): Promise<Step> => {
          const { to } = step
          const from = step.action === 'update' ? step.from : undefined
          const before = await this.#records.find(to.id)
          const { settings: chosen = {}, features = [] } = choices[to.id] ?? {}
          const given = from ? { ...before?.settings, ...chosen } : chosen
          return {
            ...{ manifest: to, from, before },
            features: from ? (before?.features ?? []) : features,
            settings: resolveSettings(to, { given, saved: before?.settings, port: this.#port }),
          }
        }),
      )
      this.#installation = {
        app: { ...named(this.#offered(id)), url: urlOf(id, this.#port) },
        action: steps.some(({ manifest, from }) => manifest.id === id && from)
          ? 'update'
          : 'install',
        status: 'running',
        error: null,
        apps: steps.map(({ manifest, from }) => ({
          ...named(manifest),
          ...{
            version: manifest.version,
            from: from?.version ?? null,
            status: 'waiting',
            stage: null,
          },
        })),
        log: [],
      }
      void this.#run(id, this.#installation, steps).finally(() => {
        this.#busy = false
      })
    } catch (error) {
      this.#busy = false
      throw error
    }
  }

  async #run(id: string, state: InstallationState, steps: Step[]): Promise<void> {
    const undo: (() => Promise<void>)[] = []
    let current: InstallationState['apps'][number] | undefined
    const watch = watcherOf(state)
    try {
      for (const [index, step] of steps.entries()) {
        const { manifest, from, before, features } = step
        const app = state.apps[index]
        if (!app) continue
        current = app
        app.status = 'running'
        const settings = await this.#connect(step)
        // Before the app changes: its data must never outlive the secrets it was created with. Those
        // that this version does not use stay too, for the previous one or for a next one.
        this.#records.save(manifest.id, {
          requested: from ? (before?.requested ?? true) : manifest.id === id,
          settings: { ...before?.settings, ...settings },
          features,
        })
        const installation = this.#installationOf(manifest, settings, features)
        if (from) {
          // If it fails, or if another one does, `#restoreAll` finds it.
          await this.#engine.update(installation, watch(app))
          app.status = 'done'
          continue
        }
        const forget = () => {
          if (before) this.#records.save(manifest.id, before)
          else this.#records.remove(manifest.id)
        }
        await this.#engine.install(installation, watch(app)).catch(async (error: unknown) => {
          // The engine may have lost its voice and not its work: keep the secrets then.
          if (error instanceof Refusal && error.reason === 'engine-failed') {
            forget()
            await this.#disconnect(manifest)
          }
          throw error
        })
        app.status = 'done'
        undo.unshift(async () => {
          await this.#disconnect(manifest)
          // Data from an earlier installation is not ours to erase.
          await this.#engine.uninstall(manifest.id, { data: before === undefined })
          forget()
          app.status = 'removed'
        })
      }
      if (steps.some(({ from }) => from)) await this.#engine.finish()
      state.status = 'done'
    } catch (error) {
      this.#onError(error)
      if (current) current.status = 'failed'
      state.error = error instanceof Error ? error.message : String(error)
      // Before the new apps go: the versions that need them would keep them here.
      await this.#restoreAll(state).catch(this.#onError)
      for (const step of undo) await step().catch(this.#onError)
      state.status = 'failed'
    }
  }

  #installationOf(manifest: Manifest, settings: Settings, features: string[]) {
    const known = new Set(manifest.features.map((feature) => feature.id))
    return {
      ...this.#catalog.release(manifest),
      settings,
      features: features.filter((feature) => known.has(feature)),
    }
  }

  /** The engine may be starting again, and an update it left must not wait for someone to notice. */
  async #patientList(): Promise<EngineApp[]> {
    for (let left = ENGINE_TRIES; ; left -= 1) {
      try {
        return await this.#engine.list()
      } catch (error) {
        const away = error instanceof Refusal && error.reason === 'engine-unreachable'
        if (!away || left === 0) throw error
        await sleep(ENGINE_PAUSE)
      }
    }
  }

  /** Puts back every app whose update is not finished. Tries them all before it complains. */
  async #restoreAll(state?: InstallationState): Promise<void> {
    const unfinished = (await this.#patientList()).flatMap(({ id, previous }) =>
      previous === null ? [] : [this.#catalog.manifest(id, previous)],
    )
    const failures = new Map<string, unknown>()
    for (const manifest of inOrder(unfinished)) {
      const app = state?.apps.find(({ id }) => id === manifest.id)
      try {
        await this.#restore(manifest, app && state && watcherOf(state)(app))
      } catch (error) {
        failures.set(manifest.id, error)
      }
    }
    for (const app of state?.apps ?? []) {
      // The one that failed before anything changed is as it was too.
      if (app.from === null || app.status === 'waiting') continue
      app.status = failures.has(app.id) ? 'failed' : 'restored'
    }
    const [first, ...others] = failures.values()
    for (const error of others) this.#onError(error)
    if (first !== undefined) throw first
  }

  async #restore(manifest: Manifest, watcher: Watcher = SILENT): Promise<void> {
    const { id, name, auth } = manifest
    const record = await this.#records.find(id)
    if (!record) throw new Error(`Nothing is known of ${id}`)
    // Every value it had is there, the ones that were worked out included.
    const settings = Object.fromEntries(
      manifest.settings.map(({ key }) => [key, record.settings[key] ?? '']),
    )
    // The new version may have changed how it signs people in. Without Coreloom Auth, the rest is
    // still worth putting back.
    if (auth) {
      const url = urlOf(id, this.#port)
      await this.#engine.declare({ id, name, url, ...auth }).catch(this.#onError)
    }
    await this.#engine.restore(this.#installationOf(manifest, settings, record.features), watcher)
  }

  /** Undoes the updates that something interrupted: the engine, the Hub, or a power cut. */
  recover(): Promise<void> {
    return this.#alone(() => this.#restoreAll())
  }

  /** Declares an app to Coreloom Auth, which is there by then, and gives its settings the result. */
  async #connect({ manifest, settings }: Step): Promise<Settings> {
    if (!manifest.auth) return settings
    const { id, name, auth } = manifest
    const credentials = await this.#engine.declare({
      id,
      name,
      url: urlOf(id, this.#port),
      ...auth,
    })
    // The rest does not change: a secret that is saved is not made again.
    const options = { given: settings, saved: settings, port: this.#port, credentials }
    return resolveSettings(manifest, options)
  }

  /** An app that is still declared harms nobody: Coreloom Auth being stopped must not keep it here. */
  async #disconnect({ id, auth }: Manifest): Promise<void> {
    if (auth) await this.#engine.withdraw(id).catch(this.#onError)
  }

  start(id: string): Promise<void> {
    return this.#alone(() => this.#engine.start(id))
  }

  stop(id: string): Promise<void> {
    return this.#alone(() => this.#engine.stop(id))
  }

  /** With `unused`, also removes the apps that were only there for this one. */
  uninstall(id: string, { data, unused }: { data: boolean; unused: boolean }): Promise<void> {
    return this.#alone(async () => {
      const manifests = await this.#manifests()
      const dependents = dependentsOf(manifests, id)
      if (dependents.length > 0) {
        throw new Refusal('required', `Needed by ${dependents.map(({ name }) => name).join(', ')}`)
      }
      const also = unused ? unusedWithout(manifests, this.#records.requested(), id) : []
      for (const app of [...manifests.filter((it) => it.id === id), ...also]) {
        await this.#engine.uninstall(app.id, { data })
        await this.#disconnect(app)
        if (data) this.#records.remove(app.id)
        if (data && app.id === AUTH_APP_ID) this.#onAccountsErased()
      }
    })
  }
}
