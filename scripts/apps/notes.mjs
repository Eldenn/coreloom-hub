// An app whose people sign in elsewhere. It reads the settings of its issuer before it starts, from
// inside its container, at the very address browsers use.
import { createServer } from 'node:http'

const { APP_URL, ISSUER, CLIENT_SECRET, GREETING } = process.env
const settings = await (await fetch(`${ISSUER}/.well-known/openid-configuration`)).json()
let person = null

createServer(async (request, response) => {
  const url = new URL(request.url, APP_URL)
  const json = (body, status = 200) => response.writeHead(status).end(JSON.stringify(body))
  if (url.pathname === '/health') return json({ status: 'ok' })
  if (url.pathname === '/me') return json({ person, greeting: GREETING })
  if (url.pathname === '/auth/login') {
    const location = `${settings.authorization_endpoint}?redirect_uri=${APP_URL}/auth/callback`
    return response.writeHead(302, { location }).end()
  }
  if (url.pathname === '/auth/callback') {
    const answer = await fetch(`${settings.token_endpoint}?code=${url.searchParams.get('code')}`, {
      headers: { authorization: `Bearer ${CLIENT_SECRET}` },
    })
    person = answer.ok ? (await answer.json()).sub : null
    return response.writeHead(302, { location: `${APP_URL}/me` }).end()
  }
  if (url.pathname === '/auth/backchannel-logout') {
    person = null
    return json({})
  }
  json({}, 404)
}).listen(3000)
