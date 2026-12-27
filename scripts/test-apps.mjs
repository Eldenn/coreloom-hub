// Asks an installed engine for two small apps, then signs in from one to the other. This is what the
// whole Hub rests on: one address that means the same thing in a browser and in a container.
// Usage: node scripts/test-apps.mjs install | check | catalog <folder> [version] | sign-in |
// update | uninstall
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { connect } from 'node:net'
import { text } from 'node:stream/consumers'
import { setTimeout as sleep } from 'node:timers/promises'

const IMAGE = process.env.TEST_APP_IMAGE ?? 'node:26.3.0-alpine'
const port = process.env.HUB_HTTP_PORT ?? '8480'
const address = (name) => `http://${name}.coreloom.localhost:${port}`
// A dollar and a quote: what a careless copy into a file would break.
const GREETING = 'It\'s $HOME "sweet" ${home}'

function docker(args, input) {
  const { status, stdout, stderr } = spawnSync('docker', args, { input, encoding: 'utf8' })
  if (status !== 0) throw new Error(`docker ${args[0]}: ${stderr}`)
  return stdout.trim()
}

/** The engine only listens on a file, in its own container: the test has to ask from there. */
function engine(method, path, body) {
  const script = `
    const { request } = require('node:http')
    const socketPath = '/run/engine/engine.sock'
    const [method, path] = process.argv.slice(1)
    // Node only announces a body by itself for POST.
    const headers = { 'transfer-encoding': 'chunked' }
    process.stdin.pipe(request({ socketPath, method, path, headers }, (response) => {
      process.stdout.write(response.statusCode + '\\n')
      response.pipe(process.stdout)
    }))`
  const answer = docker(
    ['exec', '--interactive', 'coreloom-hub-engine-1', 'node', '-e', script, method, path],
    JSON.stringify(body ?? {}),
  )
  const [status, ...lines] = answer.split('\n')
  return { status: Number(status), events: lines.map((line) => JSON.parse(line)) }
}

function image() {
  docker(['pull', '--quiet', IMAGE])
  const digests = JSON.parse(
    docker(['image', 'inspect', '--format', '{{json .RepoDigests}}', IMAGE]),
  )
  return digests[0].replace(/^.*@/, `${IMAGE}@`)
}

function app(id, { version = '1.0.0', mark = '.', requires = {}, auth, settings, environment }) {
  const script = readFileSync(new URL(`./apps/${id}.mjs`, import.meta.url), 'utf8')
  const description = { en: id, fr: id }
  const manifest = {
    ...{ schema: 1, id: `coreloom-${id}`, name: id, description, version, requires },
    resources: { memory: '64MB', disk: '1MB' },
    web: { service: 'web', port: 3000 },
    health: '/health',
    ...(auth && {
      auth: { callback: '/auth/callback', backchannelLogout: '/auth/backchannel-logout' },
    }),
    settings,
    backup: { volumes: ['data'] },
  }
  const node = { image: image(), entrypoint: ['node', '--input-type=module', '-e'] }
  const compose = {
    services: {
      // Leaves a mark in the volume, and stops: the web service must wait for it.
      setup: {
        ...node,
        command: [`await (await import('node:fs/promises')).appendFile('/data/setups', '${mark}')`],
        volumes: ['data:/data'],
      },
      web: {
        ...node,
        command: [script.replaceAll('$', '$$$$')],
        environment,
        volumes: ['data:/data'],
        depends_on: { setup: { condition: 'service_completed_successfully' } },
      },
    },
    volumes: { data: null },
  }
  return { manifest: JSON.stringify(manifest), compose: JSON.stringify(compose) }
}

const auth = (version) => ({
  ...app('auth', {
    version,
    settings: [
      { key: 'APP_URL', type: 'derived', from: 'app.url' },
      { key: 'CLIENT_SECRET', type: 'generated' },
    ],
    environment: { APP_URL: '${APP_URL}', CLIENT_SECRET: '${CLIENT_SECRET}' },
  }),
  settings: { APP_URL: address('auth'), CLIENT_SECRET: 'the-secret-of-notes' },
})

const notes = ({ version, mark } = {}) => ({
  ...app('notes', {
    ...{ version, mark },
    requires: { 'coreloom-auth': '^1.0.0' },
    auth: true,
    settings: [
      { key: 'APP_URL', type: 'derived', from: 'app.url' },
      { key: 'ISSUER', type: 'derived', from: 'auth.issuer' },
      { key: 'CLIENT_ID', type: 'derived', from: 'auth.client-id' },
      { key: 'CLIENT_SECRET', type: 'derived', from: 'auth.client-secret' },
      { key: 'GREETING', type: 'text', label: { en: 'Greeting', fr: 'Accueil' } },
    ],
    environment: {
      APP_URL: '${APP_URL}',
      ISSUER: '${ISSUER}',
      CLIENT_ID: '${CLIENT_ID}',
      CLIENT_SECRET: '${CLIENT_SECRET}',
      GREETING: '${GREETING}',
    },
  }),
  settings: {
    ...{
      APP_URL: address('notes'),
      ISSUER: `${address('auth')}/oidc`,
      CLIENT_ID: 'notes',
      CLIENT_SECRET: 'the-secret-of-notes',
      GREETING,
    },
  },
})

const install = (app) => engine('POST', '/apps', app).events.at(-1)
const update = (app) => engine('POST', '/updates', app).events.at(-1)
const restore = (app) => engine('POST', '/updates/restore', app).events.at(-1)
const DONE = { type: 'done' }

/** Follows redirections, and goes to this machine for any *.localhost, like a browser. */
async function visit(url) {
  const lookup = (_host, _options, done) => done(null, [{ address: '127.0.0.1', family: 4 }])
  // A new connection each time: Traefik closes the ones that stay idle while Docker works.
  const response = await new Promise((resolve, reject) => {
    request(url, { lookup, agent: false }, resolve).on('error', reject).end()
  })
  const body = await text(response)
  const { location } = response.headers
  return location ? visit(new URL(location, url)) : { status: response.statusCode, body }
}
const get = async (url) => JSON.parse((await visit(url)).body)

const inspect = (container) =>
  docker(['inspect', '--format', '{{.State.Health.Status}}', container])
const filesOf = (kind, id) =>
  docker([kind, 'ls', '--quiet', '--filter', `label=com.docker.compose.project=${id}`])

async function signIn() {
  // Browser → notes → auth → notes, then notes → auth from its container.
  assert.deepEqual(await get(`${address('notes')}/auth/login`), {
    person: 'ada',
    greeting: GREETING,
  })
  // The other way: auth → notes, from its container.
  assert.deepEqual(await get(`${address('auth')}/logout`), [200])
  assert.equal((await get(`${address('notes')}/me`)).person, null)
}

async function check() {
  assert.deepEqual(
    engine('GET', '/apps').events[0].map(({ id, running, previous }) => [id, running, previous]),
    [
      ['coreloom-auth', true, null],
      ['coreloom-notes', true, null],
    ],
  )
  await signIn()
}

const steps = {
  /** Adds the app to a catalog, for a Hub to offer it with the real Coreloom Auth. */
  catalog(folder, version = '1.0.0') {
    const { manifest, compose } = notes({ version, mark: `${version} ` })
    const release = `${folder}/coreloom-notes/${version}`
    mkdirSync(release, { recursive: true })
    writeFileSync(`${release}/coreloom.yaml`, manifest)
    writeFileSync(`${release}/compose.yaml`, compose)
  },

  async install() {
    assert.match(install(notes()).message, /needs coreloom-auth \^1\.0\.0 first/)

    // A page of the Hub follows an installation: Traefik must not hang up when it joins an app.
    const hub = connect(port, '127.0.0.1')
    hub.write(`GET /api/health HTTP/1.1\r\nHost: hub.coreloom.localhost:${port}\r\n\r\n`)
    await once(hub, 'data')
    assert.deepEqual(install(auth()), { type: 'done' })
    await sleep(1000)
    assert.ok(!hub.closed && !hub.readableEnded, 'Traefik closed an open connection')
    hub.destroy()

    // An address that leads nowhere: the app cannot start, and leaves nothing behind.
    const broken = notes()
    broken.settings.ISSUER = `${address('nowhere')}/oidc`
    assert.equal(install(broken).type, 'error')
    assert.equal(filesOf('volume', 'coreloom-notes'), '')
    assert.equal(filesOf('network', 'coreloom-notes'), '')
    assert.equal(engine('GET', '/apps').events[0].length, 1)

    const { events } = engine('POST', '/apps', notes())
    assert.deepEqual(events.at(-1), { type: 'done' })
    assert.deepEqual(
      events.filter(({ type }) => type === 'step').map(({ step }) => step),
      ['download', 'create', 'start', 'check'],
    )
    assert.ok(!JSON.stringify(events).includes('the-secret-of-notes'))
    assert.match(install(notes()).message, /already installed/)

    // Each app keeps to its own network.
    const reach = (host) =>
      docker([
        ...['exec', 'coreloom-notes-web-1', 'node', '-e'],
        `fetch('http://${host}:3000/health').then(() => console.log('in'), () => console.log('out'))`,
      ])
    assert.equal(reach('coreloom-notes-web-1'), 'in')
    assert.equal(reach('coreloom-auth-web-1'), 'out')
    await check()
  },

  check,

  // Without the engine, which stops with the Hub.
  'sign-in': signIn,

  async update() {
    const marks = () => docker(['exec', 'coreloom-notes-web-1', 'cat', '/data/setups'])
    const copies = () => docker(['volume', 'ls', '--quiet', '--filter', 'label=coreloom.copy'])
    const stateOfNotes = () => engine('GET', '/apps').events[0][1]
    const before = marks()

    // A new version that fills the data with its own, and then does not start.
    const broken = notes({ version: '1.1.0', mark: 'broken' })
    broken.settings.ISSUER = `${address('nowhere')}/oidc`
    assert.equal(update(broken).type, 'error')
    assert.deepEqual([stateOfNotes().version, stateOfNotes().previous], ['1.0.0', '1.0.0'])
    assert.equal(engine('POST', '/apps/coreloom-notes/start').status, 409)
    // As after a power cut: the engine has to find what it left.
    docker(['restart', 'coreloom-hub-engine-1'])
    while (inspect('coreloom-hub-engine-1') !== 'healthy') await sleep(500)
    assert.deepEqual(restore(notes()), DONE)
    assert.equal(marks(), `${before}.`)
    assert.equal(copies(), '')
    await check()

    assert.deepEqual(update(notes({ version: '1.1.0', mark: '+' })), DONE)
    assert.equal(marks(), `${before}.+`)
    assert.notEqual(copies(), '')
    // The app the others need, while they are there.
    assert.deepEqual(update(auth('1.1.0')), DONE)
    assert.equal(engine('POST', '/updates/finish').status, 200)
    assert.equal(copies(), '')
    assert.deepEqual([stateOfNotes().version, stateOfNotes().previous], ['1.1.0', null])
    await check()
  },

  async uninstall() {
    const refused = engine('DELETE', '/apps/coreloom-auth')
    assert.equal(refused.status, 409)
    assert.match(refused.events[0].message, /required by coreloom-notes/)

    assert.equal(engine('POST', '/apps/coreloom-notes/stop').status, 200)
    assert.equal(engine('GET', '/apps').events[0][1].running, false)
    assert.equal(engine('POST', '/apps/coreloom-notes/start').status, 200)
    await check()

    // Data stays unless it is asked for, and survives an installation that fails.
    assert.equal(engine('DELETE', '/apps/coreloom-notes').status, 200)
    assert.notEqual(filesOf('volume', 'coreloom-notes'), '')
    const broken = notes()
    broken.settings.ISSUER = `${address('nowhere')}/oidc`
    assert.equal(install(broken).type, 'error')
    assert.notEqual(filesOf('volume', 'coreloom-notes'), '')
    assert.deepEqual(install(notes()), { type: 'done' })

    for (const id of ['coreloom-notes', 'coreloom-auth']) {
      assert.equal(engine('DELETE', `/apps/${id}`, { data: true }).status, 200)
      assert.equal(filesOf('volume', id), '')
      assert.equal(filesOf('network', id), '')
    }
    assert.equal((await visit(address('notes'))).status, 404)
  },
}

const [step, ...args] = process.argv.slice(2)
if (!Object.hasOwn(steps, step))
  throw new Error(
    'Usage: test-apps.mjs install | check | catalog <folder> [version] | sign-in | update | uninstall',
  )
await steps[step](...args)
console.log(`${step}: ok`)
