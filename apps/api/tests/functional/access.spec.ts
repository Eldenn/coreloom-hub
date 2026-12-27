import app from '@adonisjs/core/services/app'
import { test } from '@japa/runner'
import { Access } from '#app/access/services/access'
import { ORIGIN, signIn } from '#tests/session'

const access = () => app.container.make(Access)

test.group('Access', () => {
  test('answers nobody without a session: {0} {1}')
    .with([
      ['get', '/api/apps'],
      ['get', '/api/apps/coreloom-crew/plan'],
      ['get', '/api/account'],
      ['get', '/api/installation'],
      ['post', '/api/apps/coreloom-crew/installation'],
      ['post', '/api/apps/coreloom-crew/start'],
      ['post', '/api/apps/coreloom-crew/stop'],
      ['post', '/api/recovery'],
      ['delete', '/api/apps/coreloom-crew'],
    ] as const)
    .run(async ({ client }, [method, url]) => {
      const response = await client[method](url)
        .header('origin', ORIGIN)
        .header('cookie', 'hub_session=made-up')
      response.assertStatus(401)
      response.assertBodyContains({ reason: 'signed-out' })
    })

  test('opens with a code from the terminal, however it is typed, and only once', async ({
    client,
  }) => {
    const code = (await access()).createCode()
    const open = (typed: string) =>
      client.post('/api/session').header('origin', ORIGIN).json({ code: typed })
    const response = await open(` ${code.toLowerCase().replace('-', ' ')} `)
    response.assertStatus(204)
    const cookie = String(response.header('set-cookie'))
    for (const part of ['HttpOnly', 'SameSite=Strict', 'Max-Age=43200']) {
      response.assert?.include(cookie, part)
    }
    const again = await open(code)
    again.assertStatus(401)
    again.assertBodyContains({ reason: 'wrong-code' })
  })

  test('refuses an old code, and the one before the last', async ({ assert }) => {
    const service = await access()
    const first = service.createCode()
    const second = service.createCode()
    assert.isUndefined(service.open(first))
    const now = Date.now
    Date.now = () => now() + 16 * 60_000
    try {
      assert.isUndefined(service.open(second))
    } finally {
      Date.now = now
    }
  })

  test('refuses a request made by a page of another app', async ({ client }) => {
    const headers = await signIn(client)
    for (const origin of ['http://auth.coreloom.localhost', 'null']) {
      const response = await client
        .post('/api/apps/coreloom-crew/stop')
        .headers({ ...headers, origin })
      response.assertStatus(403)
    }
  })

  test('closes', async ({ client }) => {
    const headers = await signIn(client)
    ;(await client.get('/api/installation').headers(headers)).assertStatus(200)
    ;(await client.delete('/api/session').headers(headers)).assertBody({ redirectTo: null })
    ;(await client.get('/api/installation').headers(headers)).assertStatus(401)
  })
})
