// Stands in for Coreloom Auth: signs in whoever comes, the way OpenID Connect does it, and calls the
// apps back when that person signs out.
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { text } from 'node:stream/consumers'

const { APP_URL, CLIENT_SECRET } = process.env
const ISSUER = `${APP_URL}/oidc`
const codes = new Set()
const callbacks = new Set()

createServer(async (request, response) => {
  const url = new URL(request.url.replace(/^\/oidc/, ''), APP_URL)
  const json = (body, status = 200) => response.writeHead(status).end(JSON.stringify(body))
  if (url.pathname === '/health') return json({ status: 'ok' })
  if (url.pathname === '/.well-known/openid-configuration') {
    return json({ authorization_endpoint: `${ISSUER}/auth`, token_endpoint: `${ISSUER}/token` })
  }
  if (url.pathname === '/auth') {
    const back = new URL(url.searchParams.get('redirect_uri'))
    const code = randomUUID()
    codes.add(code)
    callbacks.add(`${back.origin}/auth/backchannel-logout`)
    back.searchParams.set('code', code)
    return response.writeHead(302, { location: back.href }).end()
  }
  if (url.pathname === '/token') {
    if (request.headers.authorization !== `Basic ${btoa(`notes:${CLIENT_SECRET}`)}`) {
      return json({}, 401)
    }
    const form = new URLSearchParams(await text(request))
    const claims = Buffer.from(JSON.stringify({ email: 'ada' })).toString('base64url')
    return codes.delete(form.get('code')) ? json({ id_token: `.${claims}.` }) : json({}, 400)
  }
  if (url.pathname === '/logout') {
    const answers = await Promise.all(
      [...callbacks].map((callback) =>
        fetch(callback, { method: 'POST' }).then(({ status }) => status),
      ),
    )
    return json(answers)
  }
  json({}, 404)
}).listen(3000)
