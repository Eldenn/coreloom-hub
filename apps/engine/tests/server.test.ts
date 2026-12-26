import { mkdtemp, rm } from 'node:fs/promises'
import { request, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { text } from 'node:stream/consumers'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { Engine } from '../src/engine.ts'
import { listen } from '../src/server.ts'

let folder: string
let server: Server
const socketPath = () => path.join(folder, 'run', 'engine.sock')

function ask(method: string, url: string, body = '') {
  return new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
    const headers = { 'content-length': Buffer.byteLength(body) }
    request({ socketPath: socketPath(), method, path: url, headers }, async (response) =>
      resolve({ status: response.statusCode, body: await text(response) }),
    )
      .on('error', reject)
      .end(body)
  })
}

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'engine-'))
  const config = { port: 80, dataFolder: folder, routesFolder: folder, socket: socketPath() }
  const engine = new Engine({ docker: async () => '', config })
  server = await listen(engine, config.socket)
})
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve))
  await rm(folder, { recursive: true })
})

test('answers', async () => {
  expect(await ask('GET', '/health')).toEqual({ status: 200, body: '{"status":"ok"}' })
  expect(await ask('GET', '/apps')).toEqual({ status: 200, body: '[]' })
})

test('ends a refused installation with its reason', async () => {
  const { status, body } = await ask('POST', '/apps', '{"manifest":"{}","compose":""}')
  expect(status).toBe(200)
  expect(JSON.parse(body)).toMatchObject({
    type: 'error',
    message: expect.stringMatching(/^coreloom\.yaml/),
  })
})

test.each([
  ['not JSON', '{'],
  ['another shape', '{"manifest":"","compose":"","command":"rm"}'],
])('refuses a body that is %s', async (_name, body) => {
  expect(await ask('POST', '/apps', body)).toMatchObject({ status: 409 })
})

test.each([
  ['GET', '/'],
  ['POST', '/apps/coreloom-crew'],
  ['POST', '/apps/coreloom-crew/exec'],
  ['DELETE', '/apps/coreloom-crew/start'],
  ['DELETE', '/apps/..%2Fpostgres'],
  ['DELETE', '/apps/postgres'],
  ['POST', '/accounts/start'],
  ['GET', '/accounts/declare'],
])('knows no other operation: %s %s', async (method, url) => {
  expect(await ask(method, url)).toMatchObject({ status: 404 })
})

test('refuses what cannot be done now', async () => {
  expect(await ask('POST', '/apps/coreloom-crew/start')).toEqual({
    status: 409,
    body: '{"message":"coreloom-crew is not installed"}',
  })
})
