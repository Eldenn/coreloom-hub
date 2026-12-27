import { type IncomingMessage, request } from 'node:http'
import { createInterface } from 'node:readline'
import { text } from 'node:stream/consumers'
import vine from '@vinejs/vine'
import { Refusal } from '#app/shared/exceptions/refusal'

const appsOutput = vine.create(
  vine.array(
    vine.object({
      id: vine.string(),
      version: vine.string(),
      running: vine.boolean(),
      previous: vine.string().nullable(),
    }),
  ),
)
const credentialsOutput = vine.create({ clientId: vine.string(), clientSecret: vine.string() })
const personOutput = vine.create({
  ok: vine.boolean(),
  id: vine.string().optional(),
  rules: vine.array(vine.string()).optional(),
})
const STAGES = ['download', 'backup', 'create', 'start', 'check', 'restore'] as const
const refusalOutput = vine.create({ message: vine.string() })
const eventOutput = vine.create({
  type: vine.enum(['step', 'log', 'done', 'error'] as const),
  step: vine.enum(STAGES).optional(),
  line: vine.string().optional(),
  message: vine.string().optional(),
})

export type EngineApp = {
  id: string
  version: string
  running: boolean
  /** The version to put back, when an update is not finished. */
  previous: string | null
}
export type EngineStage = (typeof STAGES)[number]
export type EngineInstallation = {
  manifest: string
  compose: string
  settings: Record<string, string>
  features: string[]
}
/** What an app needs to let people sign in with Coreloom Auth. */
export type Credentials = { clientId: string; clientSecret: string }
export type DeclaredApp = {
  id: string
  name: string
  url: string
  callback: string
  backchannelLogout: string
}
export type Person = { email: string; password: string; name?: string | undefined }
export type Watcher = { onStage: (stage: EngineStage) => void; onLine: (line: string) => void }

/** The only way for the Hub to act on Docker: the short list of what the engine accepts. */
export class EngineClient {
  readonly #socket: string

  constructor(socket: string) {
    this.#socket = socket
  }

  #ask(method: string, path: string, body: object = {}): Promise<IncomingMessage> {
    return new Promise((resolve, reject) => {
      const content = JSON.stringify(body)
      // Node does not announce the body of a DELETE by itself.
      const headers = { 'content-length': Buffer.byteLength(content) }
      request({ socketPath: this.#socket, method, path, headers }, resolve)
        .on('error', () =>
          reject(new Refusal('engine-unreachable', 'The engine of the Hub does not answer')),
        )
        .end(content)
    })
  }

  async #run(method: string, path: string, body?: object): Promise<unknown> {
    const response = await this.#ask(method, path, body)
    const answer: unknown = JSON.parse(await text(response))
    if (response.statusCode === 200) return answer
    const { message } = await refusalOutput.validate(answer)
    throw new Refusal('engine-failed', message)
  }

  async list(): Promise<EngineApp[]> {
    return appsOutput.validate(await this.#run('GET', '/apps'))
  }

  /** Ends when the app answers at its address. Throws when it could not be installed. */
  install(installation: EngineInstallation, watcher: Watcher): Promise<void> {
    return this.#follow('/apps', installation, watcher)
  }

  /** Not finished until `finish`: `restore` can still put the previous version and its data back. */
  update(installation: EngineInstallation, watcher: Watcher): Promise<void> {
    return this.#follow('/updates', installation, watcher)
  }

  restore(installation: EngineInstallation, watcher: Watcher): Promise<void> {
    return this.#follow('/updates/restore', installation, watcher)
  }

  /** Keeps every update at once. */
  async finish(): Promise<void> {
    await this.#run('POST', '/updates/finish')
  }

  async #follow(
    path: string,
    installation: EngineInstallation,
    { onStage, onLine }: Watcher,
  ): Promise<void> {
    const response = await this.#ask('POST', path, installation)
    for await (const line of createInterface({ input: response })) {
      const event = await eventOutput.validate(JSON.parse(line))
      if (event.type === 'done') return
      if (event.type === 'error') throw new Refusal('engine-failed', event.message ?? '')
      if (event.step) onStage(event.step)
      if (event.line !== undefined) onLine(event.line)
    }
    throw new Refusal('engine-unreachable', 'The engine stopped before the end')
  }

  async start(id: string): Promise<void> {
    await this.#run('POST', `/apps/${id}/start`)
  }

  async stop(id: string): Promise<void> {
    await this.#run('POST', `/apps/${id}/stop`)
  }

  async uninstall(id: string, options: { data: boolean }): Promise<void> {
    await this.#run('DELETE', `/apps/${id}`, options)
  }

  /** Lets people sign in to an app with Coreloom Auth. The same credentials when run again. */
  async declare(app: DeclaredApp): Promise<Credentials> {
    return credentialsOutput.validate(await this.#run('POST', '/accounts/declare', app))
  }

  async withdraw(id: string): Promise<void> {
    await this.#run('POST', '/accounts/withdraw', { id })
  }

  /** Creates an account, or changes its password. Answers with its id. */
  async savePerson(person: Person): Promise<string> {
    const answer = await personOutput.validate(
      await this.#run('POST', '/accounts/save-person', person),
    )
    if (answer.ok && answer.id !== undefined) return answer.id
    throw new Refusal('weak-password', (answer.rules ?? []).join(' '))
  }
}
