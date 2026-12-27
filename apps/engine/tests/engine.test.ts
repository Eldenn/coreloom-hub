import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Docker } from '../src/docker.ts'
import { Engine, type Installation, type Progress, Refusal } from '../src/engine.ts'

const DIGEST = `sha256:${'a'.repeat(64)}`

function app(id: string, { requires = {}, version = '1.0.0' } = {}): Installation {
  const text = { en: id, fr: id }
  const manifest = {
    ...{ schema: 1, id, name: id, description: text, version, requires },
    resources: { memory: '64MB', disk: '1MB' },
    web: { service: 'web', port: 3000 },
    health: '/health',
    settings: [{ key: 'PASSWORD', type: 'generated' }],
    features: [{ id: 'search', name: text, memory: '1GB' }],
    backup: {},
  }
  const compose = {
    services: {
      web: { image: `web@${DIGEST}`, environment: { PASSWORD: '${PASSWORD}' } },
      search: { image: `search@${DIGEST}`, profiles: ['search'] },
    },
  }
  return {
    ...{ manifest: JSON.stringify(manifest), compose: JSON.stringify(compose) },
    ...{ settings: { PASSWORD: 'a-long-password' }, features: [] },
  }
}
const AUTH = app('coreloom-auth')
const CREW = app('coreloom-crew', { requires: { 'coreloom-auth': '^1.0.0' } })

let folder: string
let calls: string[]
/** Answers instead of Docker, when it returns something. */
let answers: (call: string) => string | Error | undefined
/** What Traefik is called in each network. */
let networks: Record<string, { Aliases: string[] }>

const docker: Docker = async (args, { onLine } = {}) => {
  const call = args.join(' ')
  calls.push(call)
  const answer = answers(call)
  if (answer instanceof Error) throw answer
  if (answer !== undefined) return answer
  if (call.startsWith('ps --all')) return 'traefik-id'
  if (call.startsWith('inspect')) return JSON.stringify(networks)
  const [, verb, ...rest] = args
  const network = rest.at(-2) ?? ''
  if (args[0] === 'network' && verb === 'disconnect') delete networks[network]
  if (args[0] === 'network' && verb === 'connect') {
    networks[network] = { Aliases: rest.slice(0, -2).filter((it) => it !== '--alias') }
  }
  if (call.includes(' up --detach')) onLine?.('started with a-long-password')
  return ''
}

function engineWith(checkHealth: () => Promise<void> = async () => {}): Engine {
  const config = {
    port: 80,
    dataFolder: path.join(folder, 'data'),
    routesFolder: path.join(folder, 'routes'),
    socket: '',
  }
  return new Engine({ docker, config, checkHealth })
}

async function install(engine: Engine, request: Installation): Promise<Progress[]> {
  const events: Progress[] = []
  await engine.install(request, (event) => events.push(event))
  return events
}
const routes = () => readdir(path.join(folder, 'routes'))

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'engine-'))
  calls = []
  networks = {}
  answers = () => undefined
})
afterEach(() => rm(folder, { recursive: true }))

describe('install', () => {
  test('joins the network of the app before it starts, and opens its address after', async () => {
    const engine = engineWith()
    await engine.reconcile()
    calls = []
    const events = await install(engine, AUTH)
    const at = (part: string) => calls.findIndex((call) => call.includes(part))
    expect(at(' pull')).toBeLessThan(at('up --no-start'))
    expect(at('up --no-start')).toBeLessThan(at('network connect'))
    expect(at('network connect')).toBeLessThan(at('up --detach'))
    expect(events.flatMap((event) => (event.type === 'step' ? [event.step] : []))).toEqual([
      ...['download', 'create', 'start', 'check'],
    ])
    expect(await routes()).toEqual(['coreloom-auth.yaml', 'hub.yaml'])
    expect(
      JSON.parse(await readFile(path.join(folder, 'routes', 'coreloom-auth.yaml'), 'utf8')),
    ).toMatchObject({
      http: {
        routers: { 'coreloom-auth': { rule: 'Host(`auth.coreloom.localhost`)' } },
        services: {
          'coreloom-auth': {
            loadBalancer: { servers: [{ url: 'http://coreloom-auth-web-1:3000' }] },
          },
        },
      },
    })
  })

  test('lets two linked apps, and only them, find each other', async () => {
    const engine = engineWith()
    for (const request of [AUTH, CREW, app('coreloom-alone')]) await install(engine, request)
    const auth = 'auth.coreloom.localhost'
    const crew = 'crew.coreloom.localhost'
    expect(networks).toEqual({
      'coreloom-auth_default': { Aliases: [auth, crew, 'hub.coreloom.localhost'] },
      'coreloom-crew_default': { Aliases: [auth, crew] },
      'coreloom-alone_default': { Aliases: ['alone.coreloom.localhost'] },
    })
  })

  test('never reports a secret', async () => {
    const events = await install(engineWith(), AUTH)
    expect(events).toContainEqual({ type: 'log', line: 'started with •••' })
  })

  test('says why it failed, without the secrets', async () => {
    answers = (call) => {
      if (call.includes('up --detach')) return new Error('exited with a-long-password')
      return call.includes(' logs ') ? 'web-1 | bad password: a-long-password' : undefined
    }
    const events: Progress[] = []
    const attempt = engineWith().install(AUTH, (event) => events.push(event))
    await expect(attempt).rejects.toThrow('exited with •••')
    expect(events).toContainEqual({ type: 'log', line: 'web-1 | bad password: •••' })
  })

  test('starts the chosen features only', async () => {
    await install(engineWith(), { ...AUTH, features: ['search'] })
    expect(calls.find((call) => call.includes('up --detach'))).toContain('--profile search')
  })

  test.each([
    ['a requirement that is missing', CREW, /needs coreloom-auth \^1\.0\.0 first/],
    ['an unknown feature', { ...AUTH, features: ['other'] }, /no feature called other/],
    ['a setting without a value', { ...AUTH, settings: {} }, /PASSWORD has no value/],
    ['a bad manifest', { ...AUTH, manifest: '{}' }, /^coreloom\.yaml: /],
    [
      'a container with full power',
      {
        ...AUTH,
        compose: JSON.stringify({ services: { web: { image: `a@${DIGEST}`, privileged: true } } }),
      },
      /^compose\.yaml: .*privileged/,
    ],
  ])('refuses %s without touching Docker', async (_name, request, reason) => {
    const attempt = install(engineWith(), request)
    await expect(attempt).rejects.toThrow(Refusal)
    await expect(attempt).rejects.toThrow(reason)
    expect(calls).toEqual([])
  })

  test('refuses an app that is there, or a requirement that is too old', async () => {
    const engine = engineWith()
    await install(engine, app('coreloom-auth', { version: '0.9.0' }))
    await expect(install(engine, AUTH)).rejects.toThrow(/already installed/)
    await expect(install(engine, CREW)).rejects.toThrow(/needs coreloom-auth/)
  })

  test.each([
    ['nothing, when it created everything', '', 'down --remove-orphans --volumes'],
    ['the data that was there before', 'coreloom-auth_data', 'down --remove-orphans'],
  ])('leaves %s after a failure', async (_name, volumes, expected) => {
    answers = (call) => (call.startsWith('volume ls') ? volumes : undefined)
    const engine = engineWith(async () => {
      throw new Error('no answer')
    })
    await expect(install(engine, AUTH)).rejects.toThrow('no answer')
    expect(calls.at(-1)).toBe(`compose --project-name coreloom-auth ${expected}`)
    expect(await engine.list()).toEqual([])
    expect(networks).toEqual({})
    expect(await routes()).toEqual([])
  })
})

describe('update', () => {
  const NEXT = app('coreloom-auth', { version: '1.1.0' })
  /** The volumes there are, by the label that finds them. */
  let volumes: Record<string, string[]>
  const LIST = 'volume ls --quiet --filter label='
  const COPIES = 'coreloom.copy=coreloom-auth'

  async function installed(checkHealth?: () => Promise<void>): Promise<Engine> {
    const engine = engineWith(checkHealth)
    await install(engine, AUTH)
    volumes = { 'com.docker.compose.project=coreloom-auth': ['coreloom-auth_data'] }
    answers = (call) => {
      if (call.startsWith('volume create')) volumes[COPIES] = [call.split(' ').at(-1) ?? '']
      if (call.startsWith('inspect --format {{.Config.Image}}')) return 'engine-image'
      return call.startsWith(LIST) ? (volumes[call.slice(LIST.length)] ?? []).join('\n') : undefined
    }
    calls = []
    return engine
  }
  const update = (engine: Engine, request = NEXT) => engine.update(request, () => {})
  const at = (part: string) => calls.findIndex((call) => call.includes(part))
  const copied = (from: string, to: string) => at(`--volume ${from}:/from:ro --volume ${to}:/to`)
  const DATA = 'coreloom-auth_data'

  test('copies the data of the stopped app before the new version touches it', async () => {
    const engine = await installed()
    await update(engine)
    expect(at(' pull')).toBeLessThan(at(' stop'))
    expect(at(' stop')).toBeLessThan(copied(DATA, `${DATA}.before-update`))
    expect(copied(DATA, `${DATA}.before-update`)).toBeGreaterThan(0)
    expect(copied(DATA, `${DATA}.before-update`)).toBeLessThan(at('up --no-start'))
    expect(await engine.list()).toMatchObject([{ version: '1.1.0', previous: '1.0.0' }])
    await expect(engine.start('coreloom-auth')).rejects.toThrow('is not finished')
    await expect(engine.uninstall('coreloom-auth', { data: false })).rejects.toThrow(Refusal)

    volumes['coreloom.copy'] = [`${DATA}.before-update`]
    await engine.finish()
    expect(calls.at(-1)).toBe(`volume rm ${DATA}.before-update`)
    expect(await engine.list()).toMatchObject([{ version: '1.1.0', previous: null }])
  })

  test('puts everything back, even after a restart of the engine', async () => {
    let healthy = true
    const engine = await installed(async () => {
      if (!healthy) throw new Error('no answer')
    })
    healthy = false
    await expect(update(engine)).rejects.toThrow('no answer')
    expect(await engine.list()).toMatchObject([{ version: '1.0.0', previous: '1.0.0' }])

    const other = engineWith()
    await other.reconcile()
    expect(calls).not.toContain(`volume rm ${DATA}.before-update`)
    volumes['com.docker.compose.project=coreloom-auth']?.push('coreloom-auth_brought')
    calls = []
    await other.restore(AUTH, () => {})
    expect(at(' stop')).toBeLessThan(copied(`${DATA}.before-update`, DATA))
    expect(copied(`${DATA}.before-update`, DATA)).toBeLessThan(at('up --no-start'))
    expect(calls).toContain('volume rm coreloom-auth_brought')
    expect(calls).not.toContain(`volume rm ${DATA}`)
    expect(calls.at(-1)).toBe(`volume rm ${DATA}.before-update`)
    expect(await other.list()).toMatchObject([{ version: '1.0.0', previous: null }])
    await expect(other.restore(AUTH, () => {})).rejects.toThrow('no update to undo')
  })

  test('never puts back a copy that is not whole', async () => {
    const engine = await installed()
    const usual = answers
    answers = (call) => (call.startsWith('run ') ? new Error('disk full') : usual(call))
    await expect(update(engine)).rejects.toThrow('disk full')
    expect(calls.join()).not.toContain('up --no-start')
    answers = usual
    calls = []
    await engine.restore(AUTH, () => {})
    expect(calls.filter((call) => call.startsWith('run '))).toEqual([])
    expect(calls.join()).not.toContain(`volume rm ${DATA},`)
  })

  test('changes nothing when the new version cannot be downloaded', async () => {
    const engine = await installed()
    const usual = answers
    answers = (call) => (call.includes(' pull') ? new Error('no network') : usual(call))
    await expect(update(engine)).rejects.toThrow('no network')
    expect(calls.join()).not.toContain(' stop')
    expect(await engine.list()).toMatchObject([{ version: '1.0.0', previous: null }])
  })

  test('refuses to go back, or to begin twice', async () => {
    const engine = await installed()
    await expect(update(engine, AUTH)).rejects.toThrow('cannot be updated to 1.0.0')
    await expect(update(engine, app('coreloom-other'))).rejects.toThrow('is not installed')
    await update(engine)
    const again = app('coreloom-auth', { version: '1.2.0' })
    await expect(update(engine, again)).rejects.toThrow('is not finished')
  })
})

test('says which apps run', async () => {
  const engine = engineWith()
  await install(engine, AUTH)
  await install(engine, CREW)
  answers = (call) => (call.startsWith('ps --filter') ? 'coreloom-auth\nsomething-else' : undefined)
  expect(await engine.list()).toEqual([
    { id: 'coreloom-auth', version: '1.0.0', running: true, previous: null },
    { id: 'coreloom-crew', version: '1.0.0', running: false, previous: null },
  ])
})

describe('uninstall', () => {
  test('refuses while another app needs it', async () => {
    const engine = engineWith()
    await install(engine, AUTH)
    await install(engine, CREW)
    await expect(engine.uninstall('coreloom-auth', { data: true })).rejects.toThrow(
      'coreloom-auth is required by coreloom-crew',
    )
    await engine.uninstall('coreloom-crew', { data: false })
    expect(calls).toContain('compose --project-name coreloom-crew down --remove-orphans')
    await engine.uninstall('coreloom-auth', { data: true })
    expect(calls).toContain('compose --project-name coreloom-auth down --remove-orphans --volumes')
    expect(await engine.list()).toEqual([])
  })

  test('keeps the app when Docker fails, so that it can be tried again', async () => {
    const engine = engineWith()
    await install(engine, AUTH)
    answers = (call) => (call.includes(' down ') ? new Error('busy') : undefined)
    await expect(engine.uninstall('coreloom-auth', { data: false })).rejects.toThrow('busy')
    expect(await engine.list()).toHaveLength(1)
  })

  test('knows nothing of what it did not install', async () => {
    const engine = engineWith()
    for (const act of [
      () => engine.start('coreloom-hub'),
      () => engine.stop('coreloom-hub'),
      () => engine.uninstall('coreloom-hub', { data: true }),
    ]) {
      await expect(act()).rejects.toThrow('coreloom-hub is not installed')
    }
  })
})

test('puts a new Traefik back in the networks, and leaves one that is right alone', async () => {
  const engine = engineWith()
  await install(engine, AUTH)
  await install(engine, CREW)
  const expected = structuredClone(networks)
  networks = {}
  await engine.reconcile()
  expect(networks).toEqual(expected)
  calls = []
  await engine.reconcile()
  expect(calls.filter((call) => call.startsWith('network'))).toEqual([])
})

test('asks Coreloom Auth through its input, once it is there', async () => {
  const engine = engineWith()
  const app = { id: 'coreloom-crew' }
  await expect(engine.accounts('declare', app)).rejects.toThrow('coreloom-auth is not installed')
  await install(engine, AUTH)
  answers = (call) => (call.startsWith('exec') ? '{"clientId":"id"}' : undefined)
  expect(await engine.accounts('declare', app)).toEqual({ clientId: 'id' })
  expect(calls.at(-1)).toBe('exec --interactive coreloom-auth-accounts-1 coreloom-accounts declare')
})

test('does one thing at a time', async () => {
  let running = 0
  const engine = engineWith(async () => {
    running += 1
    expect(running).toBe(1)
    await new Promise((resolve) => setTimeout(resolve, 10))
    running -= 1
  })
  await Promise.all([install(engine, AUTH), install(engine, app('coreloom-alone'))])
})
