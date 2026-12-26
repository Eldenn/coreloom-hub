import app from '@adonisjs/core/services/app'
import type { ApiClient } from '@japa/api-client'
import { test } from '@japa/runner'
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
  for (const id of ['coreloom-crew', 'coreloom-auth']) {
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
    response.assert?.lengthOf(response.body(), 2)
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
