import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

/** Just enough of Coreloom Auth to sign someone in, without asking anything. */
export async function startFakeLogto(clientId: string) {
  const { publicKey, privateKey } = await generateKeyPair('ES384')
  const key = { ...(await exportJWK(publicKey)), alg: 'ES384', kid: 'fake', use: 'sig' }
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = Object(server.address())
  const issuer = `http://127.0.0.1:${port}/oidc`
  let nonce = ''

  const sign = (claims: Record<string, unknown>) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'ES384', kid: 'fake' })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('5 minutes')
      .sign(privateKey)

  const fake = {
    issuer,
    /** Who signs in next. */
    person: 'ada',
    sign,
    logoutToken: (sub: string, sid: string) =>
      sign({
        ...{ sub, sid, jti: randomUUID() },
        events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
      }),
    stop: () => new Promise((resolve) => server.close(resolve)),
  }

  server.on('request', async (request, response) => {
    const url = new URL(request.url ?? '/', issuer)
    const json = (body: object) =>
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (url.pathname.endsWith('/openid-configuration')) {
      return json({
        issuer,
        authorization_endpoint: `${issuer}/auth`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        end_session_endpoint: `${issuer}/session/end`,
        response_types_supported: ['code'],
        id_token_signing_alg_values_supported: ['ES384'],
      })
    }
    if (url.pathname === '/oidc/jwks') return json({ keys: [key] })
    if (url.pathname === '/oidc/auth') {
      nonce = url.searchParams.get('nonce') ?? ''
      const back = new URL(url.searchParams.get('redirect_uri') ?? '')
      back.search = String(
        new URLSearchParams({
          ...{ code: 'code', iss: issuer, state: url.searchParams.get('state') ?? '' },
        }),
      )
      return response.writeHead(303, { location: back.href }).end()
    }
    const id_token = await sign({ sub: fake.person, sid: `sid-${fake.person}`, nonce })
    json({ access_token: 'token', token_type: 'Bearer', expires_in: 3600, id_token })
  })
  return fake
}
