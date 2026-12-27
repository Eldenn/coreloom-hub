import { chmod, mkdir, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import { z } from 'zod'
import { ACCOUNTS_COMMANDS, type Engine, Refusal } from './engine.ts'

const MAX_BODY_BYTES = 1024 ** 2

const installation = z.strictObject({
  manifest: z.string(),
  compose: z.string(),
  settings: z.record(z.string(), z.string()).default({}),
  features: z.array(z.string()).default([]),
})
/** Coreloom Auth checks it. */
const anyObject = z.record(z.string(), z.unknown())
const removal = z.strictObject({ data: z.boolean().default(false) })

async function readBody<Output>(request: IncomingMessage, schema: z.ZodType<Output>) {
  let text = ''
  for await (const chunk of request.setEncoding('utf8')) {
    text += chunk
    if (text.length > MAX_BODY_BYTES) throw new Refusal('the request is too large')
  }
  try {
    return schema.parse(JSON.parse(text || '{}'))
  } catch {
    throw new Refusal('the request is not valid')
  }
}

function answer(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

/** One JSON object per line, as things happen. The last one is `done` or `error`. */
async function stream(
  response: ServerResponse,
  operation: (send: (event: object) => void) => Promise<void>,
): Promise<void> {
  const send = (event: object) => response.write(`${JSON.stringify(event)}\n`)
  response.writeHead(200, { 'content-type': 'application/x-ndjson' })
  // The operation goes on if the Hub stops listening: half an installation is worse.
  await operation(send).then(
    () => send({ type: 'done' }),
    (error: unknown) => send({ type: 'error', message: messageOf(error) }),
  )
  response.end()
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function handle(engine: Engine, request: IncomingMessage, response: ServerResponse) {
  const operation = `${request.method} ${request.url}`
  if (operation === 'GET /health') return answer(response, 200, { status: 'ok' })
  if (operation === 'GET /apps') return answer(response, 200, await engine.list())
  if (operation === 'POST /apps') {
    const body = await readBody(request, installation)
    return stream(response, (send) => engine.install(body, send))
  }
  if (operation === 'POST /updates') {
    const body = await readBody(request, installation)
    return stream(response, (send) => engine.update(body, send))
  }
  if (operation === 'POST /updates/restore') {
    const body = await readBody(request, installation)
    return stream(response, (send) => engine.restore(body, send))
  }
  if (operation === 'POST /updates/finish') {
    await engine.finish()
    return answer(response, 200, { status: 'ok' })
  }
  const command = ACCOUNTS_COMMANDS.find((name) => operation === `POST /accounts/${name}`)
  if (command) {
    return answer(response, 200, await engine.accounts(command, await readBody(request, anyObject)))
  }
  const [, id = '', action] =
    /^\/apps\/(coreloom-[a-z0-9-]+)(?:\/(start|stop))?$/.exec(request.url ?? '') ?? []
  if (id && request.method === 'POST' && action === 'start') await engine.start(id)
  else if (id && request.method === 'POST' && action === 'stop') await engine.stop(id)
  else if (id && request.method === 'DELETE' && action === undefined) {
    await engine.uninstall(id, await readBody(request, removal))
  } else return answer(response, 404, { message: 'Unknown operation' })
  answer(response, 200, { status: 'ok' })
}

/** Listens on a file rather than on the network: only a container that is given it can ask. */
export async function listen(engine: Engine, socket: string) {
  await mkdir(path.dirname(socket), { recursive: true })
  await rm(socket, { force: true })
  const server = createServer((request, response) => {
    handle(engine, request, response).catch((error: unknown) => {
      const refused = error instanceof Refusal
      if (!refused) console.error(messageOf(error))
      answer(response, refused ? 409 : 500, { message: messageOf(error) })
    })
  })
  await new Promise<void>((resolve) => server.listen(socket, resolve))
  // The Hub does not run as root.
  await chmod(socket, 0o666)
  return server
}
