import app from '@adonisjs/core/services/app'
import type { ApiClient } from '@japa/api-client'
import { test } from '@japa/runner'
import { AppRecords } from '#app/apps/services/app-records'
import { InstalledApps } from '#app/apps/services/installed-apps'
import { FakeEngine } from '#tests/fake-engine'
import { signIn } from '#tests/session'

const CREW = '/api/apps/coreloom-crew'
const TEAM = { apps: { 'coreloom-crew': { settings: { TEAM: 'Blue' }, features: ['search'] } } }

let engine: FakeEngine
let headers: Record<string, string>

/** Waits for the end of an installation, like the page does. */
async function ended() {
  const apps = await app.container.make(InstalledApps)
  while (apps.installation?.status === 'running') {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  return apps.installation
}
async function installCrew(client: ApiClient) {
  const response = await client.post(`${CREW}/installation`).headers(headers).json(TEAM)
  response.assertStatus(202)
  return ended()
}
async function erase(client: ApiClient) {
  for (const id of ['coreloom-notes', 'coreloom-crew', 'coreloom-auth']) {
    await client.delete(`/api/apps/${id}`).headers(headers).json({ data: true, unused: false })
  }
}
const settingsSent = (at: number) => Object(engine.calls[at]?.body.settings)

test.group('Apps', (group) => {
  group.each.setup(async ({ context }) => {
    engine = new FakeEngine()
    await engine.start()
    headers = await signIn(context.client)
    return async () => {
      engine.failing = undefined
      engine.stuck = undefined
      await erase(context.client)
      await engine.stop()
    }
  })

  test('lists what can be installed, without the pre-releases', async ({ client }) => {
    const response = await client.get('/api/apps').headers(headers)
    response.assertStatus(200)
    response.assertBodyContains([
      { id: 'coreloom-auth', requires: [], installed: null },
      { id: 'coreloom-crew', requires: [{ id: 'coreloom-auth', name: 'Coreloom Auth' }] },
    ])
    response.assert?.lengthOf(response.body(), 3)
  })

  test('plans the apps it needs first, and asks only what cannot be guessed', async ({
    client,
    assert,
  }) => {
    const { apps, status } = (await client.get(`${CREW}/plan`).headers(headers)).body()
    assert.equal(status, 'ready')
    assert.deepEqual(
      apps.map((it: { id: string; settings: { key: string }[] }) => [
        it.id,
        it.settings.map(({ key }) => key),
      ]),
      [
        ['coreloom-auth', []],
        ['coreloom-crew', ['TEAM', 'API_KEY']],
      ],
    )
    assert.lengthOf(engine.calls, 0)
    ;(await client.get('/api/apps/coreloom-nothing/plan').headers(headers)).assertStatus(404)
  })

  test('installs in order, with the settings it works out', async ({ client, assert }) => {
    const state = await installCrew(client)
    assert.equal(state?.status, 'done')
    assert.deepEqual(
      state?.apps.map(({ id, status }) => [id, status]),
      [
        ['coreloom-auth', 'done'],
        ['coreloom-crew', 'done'],
      ],
    )
    assert.deepInclude(state?.log[1], { app: 'Coreloom Crew', line: 'pulling coreloom-crew' })
    assert.match(settingsSent(0).DB_PASSWORD, /^[0-9a-f]{64}$/)
    assert.deepEqual(engine.accounts, [
      [
        'declare',
        {
          ...{ id: 'coreloom-crew', name: 'Coreloom Crew' },
          url: 'http://crew.coreloom.localhost:8480',
          ...{ callback: '/auth/callback', backchannelLogout: '/auth/backchannel-logout' },
        },
      ],
    ])
    assert.deepEqual(settingsSent(1), {
      APP_URL: 'http://crew.coreloom.localhost:8480',
      ISSUER: 'http://auth.coreloom.localhost:8480/oidc',
      CLIENT_ID: 'client',
      CLIENT_SECRET: 'client-secret',
      TEAM: 'Blue',
      API_KEY: '',
    })
    assert.deepEqual(engine.calls[1]?.body.features, ['search'])
    // Nothing the page can read holds a secret.
    const shown = await client.get('/api/installation').headers(headers)
    assert.notInclude(shown.text(), 'client-secret')

    const list = await client.get('/api/apps').headers(headers)
    list.assertBodyContains([
      { installed: { requiredBy: [{ id: 'coreloom-crew' }] } },
      {
        installed: {
          url: 'http://crew.coreloom.localhost:8480',
          running: true,
          unusedWithout: [{ id: 'coreloom-auth' }],
        },
      },
    ])
    ;(await client.get(`${CREW}/plan`).headers(headers)).assertBody({ status: 'installed' })
  })

  test('refuses to begin without a setting it needs', async ({ client, assert }) => {
    const response = await client
      .post(`${CREW}/installation`)
      .headers(headers)
      .json({ apps: { 'coreloom-crew': { settings: { TEAM: '' } } } })
    response.assertStatus(422)
    response.assertBodyContains({ reason: 'missing-setting' })
    assert.lengthOf(engine.calls, 0)
  })

  test('removes what it has just installed when the rest fails', async ({ client, assert }) => {
    engine.failing = 'coreloom-crew'
    const state = await installCrew(client)
    assert.equal(state?.status, 'failed')
    assert.equal(state?.error, 'no space left')
    assert.deepEqual(
      state?.apps.map(({ status }) => status),
      ['removed', 'failed'],
    )
    assert.deepEqual(engine.calls.at(-1), {
      call: 'DELETE /apps/coreloom-auth',
      body: { data: true },
    })
    assert.lengthOf(engine.apps, 0)
    assert.deepEqual(engine.accounts.at(-1), ['withdraw', { id: 'coreloom-crew' }])
  })

  test('keeps the secrets as long as the data', async ({ client, assert }) => {
    await installCrew(client)
    const removed = await client.delete(CREW).headers(headers).json({ data: false, unused: true })
    removed.assertStatus(204)
    assert.lengthOf(engine.apps, 0)
    assert.deepEqual(engine.accounts.at(-1), ['withdraw', { id: 'coreloom-crew' }])
    const first = [settingsSent(0), settingsSent(1)]

    // A failure must not take the data that was kept either.
    engine.failing = 'coreloom-crew'
    engine.calls = []
    await installCrew(client)
    assert.deepEqual(engine.calls.at(-1)?.body, { data: false })

    engine.failing = undefined
    engine.calls = []
    await installCrew(client)
    assert.deepEqual([settingsSent(0), settingsSent(1)], first)

    await erase(client)
    engine.calls = []
    await installCrew(client)
    assert.notEqual(settingsSent(0).DB_PASSWORD, first[0].DB_PASSWORD)
  })

  test('refuses to remove an app that another one needs', async ({ client, assert }) => {
    await installCrew(client)
    const response = await client
      .delete('/api/apps/coreloom-auth')
      .headers(headers)
      .json({ data: false, unused: false })
    response.assertStatus(409)
    response.assertBodyContains({ reason: 'required' })
    assert.lengthOf(engine.apps, 2)
  })

  test('does one thing at a time', async ({ client }) => {
    let open = () => {}
    engine.gate = new Promise((resolve) => {
      open = resolve
    })
    ;(await client.post(`${CREW}/installation`).headers(headers).json(TEAM)).assertStatus(202)
    const second = await client.post(`${CREW}/stop`).headers(headers)
    second.assertStatus(409)
    second.assertBodyContains({ reason: 'busy' })
    open()
    await ended()
    ;(await client.post(`${CREW}/stop`).headers(headers)).assertStatus(204)
  })

  test('says that the engine does not answer', async ({ client }) => {
    await engine.stop()
    const response = await client.get('/api/apps').headers(headers)
    response.assertStatus(503)
    response.assertBodyContains({ reason: 'engine-unreachable' })
  })
})

test.group('Updates', (group) => {
  const NOTES = '/api/apps/coreloom-notes'
  const SAVED = { DB_PASSWORD: 'made-once', RETIRED: 'made-once-too', TEAM: 'Blue' }
  const versions = () => engine.apps.map(({ id, version }) => `${id} ${version}`)
  const OLD = ['coreloom-auth 1.0.0', 'coreloom-notes 1.0.0']
  const NEW = ['coreloom-auth 1.1.0', 'coreloom-notes 1.1.0']

  group.each.setup(async ({ context }) => {
    engine = new FakeEngine()
    await engine.start()
    headers = await signIn(context.client)
    // As an older Hub left them.
    const running = { version: '1.0.0', running: true, previous: null }
    engine.apps = [
      { id: 'coreloom-auth', ...running },
      { id: 'coreloom-notes', ...running },
    ]
    const records = new AppRecords(
      await app.container.make('hub.database'),
      await app.container.make('encryption'),
    )
    const auth = { DB_PASSWORD: 'of-auth' }
    records.save('coreloom-auth', { requested: false, settings: auth, features: [] })
    const features = ['search', 'gone']
    records.save('coreloom-notes', { requested: true, settings: SAVED, features })
    return async () => {
      await erase(context.client)
      await engine.stop()
    }
  })

  async function update(client: ApiClient) {
    const settings = { COLOR: 'red' }
    const response = await client
      .post(`${NOTES}/installation`)
      .headers(headers)
      .json({ apps: { 'coreloom-notes': { settings } } })
    response.assertStatus(202)
    return ended()
  }

  test('says what can be updated, and asks only what is new', async ({ client, assert }) => {
    const list = await client.get('/api/apps').headers(headers)
    list.assertBodyContains([
      { id: 'coreloom-auth', installed: { version: '1.0.0', update: '1.1.0', unfinished: false } },
      { id: 'coreloom-notes', installed: { version: '1.0.0', update: '1.1.0' } },
    ])
    const { status, apps } = (await client.get(`${NOTES}/plan`).headers(headers)).body()
    assert.equal(status, 'ready')
    assert.deepEqual(
      apps.map((it: { id: string; from: string; settings: { key: string }[] }) => [
        ...[it.id, it.from],
        it.settings.map(({ key }) => key),
      ]),
      [
        ['coreloom-auth', '1.0.0', []],
        ['coreloom-notes', '1.0.0', ['COLOR']],
      ],
    )
  })

  test('updates an app after the one it needs, with its secrets', async ({ client, assert }) => {
    const state = await update(client)
    assert.equal(state?.status, 'done')
    assert.equal(state?.action, 'update')
    assert.deepEqual(versions(), NEW)
    assert.deepEqual(
      engine.calls.map(({ call }) => call),
      ['POST /updates', 'POST /updates', 'POST /updates/finish'],
    )
    const { NEW_SECRET, ...sent } = settingsSent(1)
    assert.match(NEW_SECRET, /^[0-9a-f]{64}$/)
    assert.deepEqual(sent, { DB_PASSWORD: 'made-once', TEAM: 'Blue', COLOR: 'red' })
    assert.deepEqual(engine.calls[1]?.body.features, ['search'])

    const list = await client.get('/api/apps').headers(headers)
    // Still there for the other one only.
    list.assertBodyContains([
      { id: 'coreloom-auth', installed: { update: null } },
      { installed: { update: null, unusedWithout: [{ id: 'coreloom-auth' }] } },
    ])
  })

  test('puts every app back when one fails', async ({ client, assert }) => {
    engine.failing = 'coreloom-notes'
    const state = await update(client)
    assert.equal(state?.status, 'failed')
    assert.equal(state?.error, 'no space left')
    assert.deepEqual(
      state?.apps.map(({ status }) => status),
      ['restored', 'restored'],
    )
    assert.deepEqual(versions(), OLD)
    const { call, body } = engine.calls.at(-1) ?? {}
    assert.equal(call, 'POST /updates/restore')
    // A secret that the new version does not use is still there.
    assert.deepEqual(body?.settings, SAVED)
    assert.deepEqual(body?.features, ['search', 'gone'])

    // What was answered, and made, is kept for the next try.
    engine.failing = undefined
    engine.calls = []
    assert.equal((await update(client))?.status, 'done')
  })

  test('keeps to what is there until an update is undone', async ({ client, assert }) => {
    engine.failing = 'coreloom-notes'
    engine.stuck = 'coreloom-notes'
    const state = await update(client)
    assert.deepEqual(
      state?.apps.map(({ status }) => status),
      ['restored', 'failed'],
    )
    const list = await client.get('/api/apps').headers(headers)
    list.assertBodyContains([
      { installed: { unfinished: false } },
      { installed: { unfinished: true } },
    ])
    const refused = await client.post(`${CREW}/installation`).headers(headers).json(TEAM)
    refused.assertStatus(409)
    refused.assertBodyContains({ reason: 'unfinished' })
    ;(await client.post('/api/recovery').headers(headers)).assertStatus(502)

    engine.stuck = undefined
    ;(await client.post('/api/recovery').headers(headers)).assertStatus(204)
    assert.deepEqual(versions(), OLD)
    assert.isTrue(engine.apps.every(({ previous }) => previous === null))
  })

  test('installs an app that needs another one updated', async ({ client, assert }) => {
    engine.apps.pop()
    engine.failing = 'coreloom-notes'
    const json = { apps: { 'coreloom-notes': { settings: { TEAM: 'Red', COLOR: 'red' } } } }
    const install = () => client.post(`${NOTES}/installation`).headers(headers).json(json)
    ;(await install()).assertStatus(202)
    assert.deepEqual(
      (await ended())?.apps.map(({ status }) => status),
      ['restored', 'failed'],
    )
    assert.deepEqual(versions(), ['coreloom-auth 1.0.0'])

    engine.failing = undefined
    ;(await install()).assertStatus(202)
    assert.equal((await ended())?.action, 'install')
    assert.deepEqual(versions(), NEW)
  })
})
