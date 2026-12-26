import {
  dependentsOf,
  type Manifest,
  type Plan,
  planInstall,
  unusedWithout,
} from '@coreloom-hub/manifest'
import type { AppRecords, Settings } from '#app/apps/services/app-records'
import type { Catalog } from '#app/apps/services/catalog'
import { resolveSettings, urlOf } from '#app/apps/services/settings'
import type { EngineClient, EngineStage } from '#app/shared/engine/engine-client'
import { Refusal } from '#app/shared/exceptions/refusal'

const LOG_LINES = 500

type Named = { id: string; name: string }
const named = ({ id, name }: Manifest): Named => ({ id, name })

/** What the person chose for each app of a plan. */
export type Choices = Record<string, { settings?: Settings; features?: string[] }>

export type InstallationState = {
  app: Named & { url: string }
  status: 'running' | 'done' | 'failed'
  error: string | null
  apps: (Named & {
    version: string
    status: 'waiting' | 'running' | 'done' | 'failed' | 'removed'
    stage: EngineStage | null
  })[]
  /** The last lines. `id` goes on growing, so that a page knows which ones it has. */
  log: { id: number; app: string; line: string }[]
}

type Dependencies = {
  catalog: Catalog
  engine: EngineClient
  records: AppRecords
  port: number
  /** For what happens after the person was answered. */
  onError: (error: unknown) => void
}

/** The apps of this machine: what is there, and what can be done with them. */
export class InstalledApps {
  readonly #catalog: Catalog
  readonly #engine: EngineClient
  readonly #records: AppRecords
  readonly #port: number
  readonly #onError: (error: unknown) => void
  #busy = false
  #installation: InstallationState | null = null

  constructor({ catalog, engine, records, port, onError }: Dependencies) {
    this.#catalog = catalog
    this.#engine = engine
    this.#records = records
    this.#port = port
    this.#onError = onError
  }

  /** The installation in progress, or the last one. */
  get installation(): InstallationState | null {
    return this.#installation
  }

  async #present(): Promise<{ manifest: Manifest; running: boolean }[]> {
    const apps = await this.#engine.list()
    return apps.map(({ id, version, running }) => ({
      manifest: this.#catalog.manifest(id, version),
      running,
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
    const updates = plan.steps.filter(({ action }) => action === 'update')
    if (updates.length > 0) {
      return { status: 'needs-update' as const, apps: updates.map(({ to }) => named(to)) }
    }
    return {
      status: 'ready' as const,
      apps: plan.steps.map(({ to }) => ({
        ...named(to),
        ...{ version: to.version, resources: to.resources, features: to.features },
        settings: to.settings.flatMap((setting) =>
          setting.type === 'text' || setting.type === 'secret' ? [setting] : [],
        ),
      })),
    }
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

  /** Answers once the installation has begun. `installation` tells the rest. */
  async install(id: string, choices: Choices): Promise<void> {
    this.#take()
    try {
      const plan = await this.#plan(id)
      const ready =
        plan.ok &&
        plan.steps.some(({ to }) => to.id === id) &&
        plan.steps.every(({ action }) => action === 'install')
      if (!ready) throw new Refusal('not-ready', `${id} cannot be installed as things are`)

      const steps = await Promise.all(
        plan.steps.map(async ({ to }) => {
          const before = await this.#records.find(to.id)
          const { settings: given = {}, features = [] } = choices[to.id] ?? {}
          return {
            manifest: to,
            before,
            features,
            settings: resolveSettings(to, { given, saved: before?.settings, port: this.#port }),
          }
        }),
      )
      this.#installation = {
        app: { ...named(this.#offered(id)), url: urlOf(id, this.#port) },
        status: 'running',
        error: null,
        apps: steps.map(({ manifest }) => ({
          ...named(manifest),
          ...{ version: manifest.version, status: 'waiting', stage: null },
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

  async #run(
    id: string,
    state: InstallationState,
    steps: {
      manifest: Manifest
      before: { requested: boolean; settings: Settings } | undefined
      features: string[]
      settings: Settings
    }[],
  ): Promise<void> {
    let lines = 0
    const undo: (() => Promise<void>)[] = []
    let current: InstallationState['apps'][number] | undefined
    try {
      for (const [index, { manifest, before, settings, features }] of steps.entries()) {
        const app = state.apps[index]
        if (!app) continue
        current = app
        app.status = 'running'
        // Before the app exists: its data must never outlive the secrets it was created with.
        this.#records.save(manifest.id, { requested: manifest.id === id, settings })
        const forget = () => {
          if (before) this.#records.save(manifest.id, before)
          else this.#records.remove(manifest.id)
        }
        await this.#engine
          .install(
            { ...this.#catalog.release(manifest), settings, features },
            {
              onStage: (stage) => {
                app.stage = stage
              },
              onLine: (line) => {
                lines += 1
                state.log.push({ id: lines, app: manifest.name, line })
                if (state.log.length > LOG_LINES) state.log.shift()
              },
            },
          )
          .catch((error: unknown) => {
            // The engine may have lost its voice and not its work: keep the secrets then.
            if (error instanceof Refusal && error.reason === 'engine-failed') forget()
            throw error
          })
        app.status = 'done'
        undo.unshift(async () => {
          // Data from an earlier installation is not ours to erase.
          await this.#engine.uninstall(manifest.id, { data: before === undefined })
          forget()
          app.status = 'removed'
        })
      }
      state.status = 'done'
    } catch (error) {
      this.#onError(error)
      if (current) current.status = 'failed'
      state.error = error instanceof Error ? error.message : String(error)
      for (const step of undo) await step().catch(this.#onError)
      state.status = 'failed'
    }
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
      for (const app of [id, ...also.map((it) => it.id)]) {
        await this.#engine.uninstall(app, { data })
        if (data) this.#records.remove(app)
      }
    })
  }
}
