import { type IncomingMessage, request } from 'node:http'
import { createInterface } from 'node:readline'
import { text } from 'node:stream/consumers'
import vine from '@vinejs/vine'
import { Refusal } from '#app/shared/exceptions/refusal'

const appsOutput = vine.create(
  vine.array(vine.object({ id: vine.string(), version: vine.string(), running: vine.boolean() })),
)
const refusalOutput = vine.create({ message: vine.string() })
const eventOutput = vine.create({
  type: vine.enum(['step', 'log', 'done', 'error'] as const),
  step: vine.enum(['download', 'create', 'start', 'check'] as const).optional(),
  line: vine.string().optional(),
  message: vine.string().optional(),
})

export type EngineApp = { id: string; version: string; running: boolean }
export type EngineStage = 'download' | 'create' | 'start' | 'check'
export type EngineInstallation = {
  manifest: string
  compose: string
  settings: Record<string, string>
  features: string[]
}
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
  async install(installation: EngineInstallation, { onStage, onLine }: Watcher): Promise<void> {
    const response = await this.#ask('POST', '/apps', installation)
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
}
