// An app whose people sign in with Coreloom Auth, or what stands in for it. It reads the settings of
// its issuer before it starts, from inside its container, at the very address browsers use.
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

const { APP_URL, ISSUER, CLIENT_ID, CLIENT_SECRET, GREETING } = process.env
const settings = await (await fetch(`${ISSUER}/.well-known/openid-configuration`)).json()
const redirect_uri = `${APP_URL}/auth/callback`
const code_verifier = randomBytes(32).toString('base64url')
const code_challenge = createHash('sha256').update(code_verifier).digest('base64url')
let person = null

async function signIn(code) {
  const answer = await fetch(settings.token_endpoint, {
    method: 'POST',
    headers: { authorization: `Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}` },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      ...{ code, redirect_uri, code_verifier },
    }),
  })
  if (!answer.ok) throw new Error(await answer.text())
  const [, claims] = (await answer.json()).id_token.split('.')
  return JSON.parse(Buffer.from(claims, 'base64url')).email
}

createServer(async (request, response) => {
  const url = new URL(request.url, APP_URL)
  const json = (body, status = 200) => response.writeHead(status).end(JSON.stringify(body))
  if (url.pathname === '/health') return json({ status: 'ok' })
  if (url.pathname === '/me') return json({ person, greeting: GREETING })
  if (url.pathname === '/auth/login') {
    const query = new URLSearchParams({
      ...{ client_id: CLIENT_ID, redirect_uri, response_type: 'code', state: 'state' },
      ...{ scope: 'openid profile email', code_challenge, code_challenge_method: 'S256' },
    })
    const location = `${settings.authorization_endpoint}?${query}`
    return response.writeHead(302, { location }).end()
  }
  if (url.pathname === '/auth/callback') {
    try {
      person = await signIn(url.searchParams.get('code'))
    } catch (error) {
      console.error(error)
      person = null
    }
    return response.writeHead(302, { location: `${APP_URL}/me` }).end()
  }
  if (url.pathname === '/auth/backchannel-logout') {
    person = null
    return json({})
  }
  json({}, 404)
}).listen(3000)
