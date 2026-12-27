import { mkdir, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { json } from 'node:stream/consumers'
import env from '#start/env'

type App = { id: string; version: string; running: boolean; previous: string | null }

/** Answers like the engine, on the same kind of file, and does nothing. */
export class FakeEngine {
  apps: App[] = []
  /** What was asked, but for the lists: "DELETE /apps/coreloom-crew", and its body. */
  calls: { call: string; body: Record<string, unknown> }[] = []
  /** What Coreloom Auth was asked: a command, and its input. */
  accounts: [string, Record<string, unknown>][] = []
  /** The client the apps are given. */
  client = { clientId: 'client', clientSecret: 'client-secret' }
  /** The id of an app whose installation fails. */
  failing: string | undefined
  /** The id of an app that cannot be put back. */
  stuck: string | undefined
  /** Holds installations until it is resolved. */
  gate: Promise<void> = Promise.resolve()

  readonly #server = createServer(async (request, response) => {
    const { method, url = '' } = request
    // biome-ignore lint/suspicious/noExplicitAny: whatever the Hub sends is what the test looks at.
    const body: any = await json(request)
    if (url.startsWith('/accounts/')) {
      this.accounts.push([url.slice('/accounts/'.length), body])
      return response.end(JSON.stringify(this.answer(url, body)))
    }
    if (method === 'GET') return response.end(JSON.stringify(this.apps))
    this.calls.push({ call: `${method} ${url}`, body })
    if (method === 'DELETE') this.apps = this.apps.filter(({ id }) => url !== `/apps/${id}`)
    if (url === '/updates/finish') for (const app of this.apps) app.previous = null
    if (!['/apps', '/updates', '/updates/restore'].includes(url)) {
      return response.end('{"status":"ok"}')
    }

    const id = /^id: (.*)$/m.exec(body.manifest)?.[1] ?? ''
    const version = /^version: (.*)$/m.exec(body.manifest)?.[1] ?? ''
    const present = this.apps.find((app) => app.id === id)
    // Like the real one: what failed half-way stays to be undone.
    if (present && url === '/updates') present.previous = present.version
    const send = (event: object) => response.write(`${JSON.stringify(event)}\n`)
    send({ type: 'step', step: 'download' })
    send({ type: 'log', line: `pulling ${id}` })
    await this.gate
    const fails = url === '/updates/restore' ? id === this.stuck : id === this.failing
    if (fails) send({ type: 'error', message: 'no space left' })
    else {
      if (present) present.version = version
      else this.apps.push({ id, version, running: true, previous: null })
      if (present && url === '/updates/restore') present.previous = null
      send({ type: 'done' })
    }
    return response.end()
  })

  private answer(url: string, { password }: Record<string, unknown>): object {
    if (url.endsWith('declare')) return this.client
    if (url.endsWith('withdraw')) return {}
    return password === 'weak'
      ? { ok: false, rules: ['min-length'] }
      : { ok: true, id: 'ada', created: true }
  }

  async start(): Promise<void> {
    const socket = env.get('ENGINE_SOCKET')
    await mkdir(path.dirname(socket), { recursive: true })
    await rm(socket, { force: true })
    await new Promise<void>((resolve) => this.#server.listen(socket, resolve))
  }

  async stop(): Promise<void> {
    if (this.#server.listening) await new Promise((resolve) => this.#server.close(resolve))
  }
}
