import app from '@adonisjs/core/services/app'
import type { ApiClient } from '@japa/api-client'
import { test } from '@japa/runner'
import { AdministratorRecord } from '#app/access/services/administrator'
import { SignIn } from '#app/access/services/sign-in'
import { FakeEngine } from '#tests/fake-engine'
import { startFakeLogto } from '#tests/fake-logto'
import { ORIGIN, signIn as signInWithCode } from '#tests/session'

const ADA = { email: 'ada@coreloom.test', password: 'correct-Horse-battery-9', name: '' }
const AUTH = { id: 'coreloom-auth', version: '1.0.0', running: true, previous: null }

let engine: FakeEngine
let logto: Awaited<ReturnType<typeof startFakeLogto>>

/** The cookies a response sets, as a browser sends them back. */
const cookiesOf = (response: { header: (name: string) => unknown }) =>
  [response.header('set-cookie')]
    .flat()
    .map((line) => String(line).split(';')[0])
    .join('; ')

/** Goes to Coreloom Auth and back, like a browser. */
async function signInWithAccount(client: ApiClient) {
  const left = await client.get('/api/session/login').redirects(0)
  const auth = await fetch(String(left.header('location')), { redirect: 'manual' })
  const back = new URL(auth.headers.get('location') ?? '')
  return client
    .get(back.pathname + back.search)
    .header('cookie', cookiesOf(left))
    .redirects(0)
}

test.group('Account', (group) => {
  group.each.setup(async () => {
    engine = new FakeEngine()
    engine.apps = [AUTH]
    await engine.start()
    logto = await startFakeLogto('client')
    const administrator = await app.container.make(AdministratorRecord)
    const hubUrl = 'http://hub.coreloom.localhost:8480'
    const signIn = new SignIn({ administrator, issuer: logto.issuer, hubUrl })
    app.container.swap(SignIn, () => signIn)
    return async () => {
      administrator.remove()
      app.container.restore(SignIn)
      await logto.stop()
      await engine.stop()
    }
  })

  test('creates the administrator, and never says their password', async ({ client, assert }) => {
    ;(await client.get('/api/session')).assertBody({ account: false })
    const headers = await signInWithCode(client)
    const account = await client.get('/api/account').headers(headers)
    account.assertBody({ available: true, email: null })

    const saved = await client.put('/api/account').headers(headers).json(ADA)
    saved.assertStatus(204)
    assert.deepEqual(engine.accounts, [
      ['save-person', { email: ADA.email, password: ADA.password }],
      [
        'declare',
        {
          ...{ id: 'coreloom-hub', name: 'Coreloom Hub' },
          url: 'http://hub.coreloom.localhost:8480',
          callback: '/api/session/callback',
          backchannelLogout: '/api/session/backchannel-logout',
        },
      ],
    ])
    ;(await client.get('/api/account').headers(headers)).assertBody({
      ...{ available: true, email: ADA.email },
    })
    ;(await client.get('/api/session')).assertBody({ account: true })
    // Stopped, or gone: only a code is left.
    engine.apps = [{ ...AUTH, running: false }]
    ;(await client.get('/api/session')).assertBody({ account: false })
  })

  test('says what is wrong with a password, and wants a session', async ({ client }) => {
    const nobody = await client.put('/api/account').header('origin', ORIGIN).json(ADA)
    nobody.assertStatus(401)
    const headers = await signInWithCode(client)
    const weak = await client
      .put('/api/account')
      .headers(headers)
      .json({ ...ADA, password: 'weak' })
    weak.assertStatus(422)
    weak.assertBody({ reason: 'weak-password', message: 'min-length' })
    engine.apps = []
    const missing = await client.put('/api/account').headers(headers).json(ADA)
    missing.assertStatus(409)
    missing.assertBodyContains({ reason: 'no-accounts' })
  })

  test('lets the administrator in with their account, and out of everything', async ({
    client,
    assert,
  }) => {
    await client
      .put('/api/account')
      .headers(await signInWithCode(client))
      .json(ADA)
    const back = await signInWithAccount(client)
    assert.equal(back.header('location'), '/')
    const headers = { cookie: cookiesOf(back), origin: ORIGIN }
    ;(await client.get('/api/apps').headers(headers)).assertStatus(200)

    const left = await client.delete('/api/session').headers(headers)
    const { redirectTo } = left.body()
    assert.include(redirectTo, `${logto.issuer}/session/end`)
    assert.include(redirectTo, 'id_token_hint=')
    ;(await client.get('/api/apps').headers(headers)).assertStatus(401)
  })

  test('refuses anyone else', async ({ client, assert }) => {
    await client
      .put('/api/account')
      .headers(await signInWithCode(client))
      .json(ADA)
    logto.person = 'eve'
    const back = await signInWithAccount(client)
    assert.equal(back.header('location'), '/?sign_in=refused')
    assert.notInclude(cookiesOf(back), 'hub_session')
  })

  test('refuses an answer that this browser did not ask for', async ({ client, assert }) => {
    const back = await client.get('/api/session/callback?code=code&state=state').redirects(0)
    assert.equal(back.header('location'), '/?sign_in=expired')
    // Without an administrator, there is nowhere to go.
    const left = await client.get('/api/session/login').redirects(0)
    assert.equal(left.header('location'), '/?sign_in=failed')
  })

  test('closes the session when they sign out of another app', async ({ client }) => {
    await client
      .put('/api/account')
      .headers(await signInWithCode(client))
      .json(ADA)
    const headers = { cookie: cookiesOf(await signInWithAccount(client)) }
    const tell = (token: string) =>
      client.post('/api/session/backchannel-logout').form({ logout_token: token })

    ;(await tell('forged')).assertStatus(400)
    // An ID token: the browser has seen one.
    ;(await tell(await logto.sign({ sub: 'ada', jti: 'x', events: {} }))).assertStatus(400)
    ;(await tell(await logto.logoutToken('ada', 'another-session'))).assertStatus(204)
    ;(await client.get('/api/account').headers(headers)).assertStatus(200)
    ;(await tell(await logto.logoutToken('ada', 'sid-ada'))).assertStatus(204)
    ;(await client.get('/api/account').headers(headers)).assertStatus(401)
  })

  test('forgets the administrator with the accounts', async ({ client }) => {
    const headers = await signInWithCode(client)
    await client.put('/api/account').headers(headers).json(ADA)
    const remove = (data: boolean) =>
      client.delete('/api/apps/coreloom-auth').headers(headers).json({ data, unused: false })
    ;(await remove(false)).assertStatus(204)
    engine.apps = [AUTH]
    ;(await client.get('/api/session')).assertBody({ account: true })
    ;(await remove(true)).assertStatus(204)
    engine.apps = [AUTH]
    ;(await client.get('/api/session')).assertBody({ account: false })
  })
})
