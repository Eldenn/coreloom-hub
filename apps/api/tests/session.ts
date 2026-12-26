import app from '@adonisjs/core/services/app'
import type { ApiClient } from '@japa/api-client'
import { Access } from '#app/access/services/access'

export const ORIGIN = 'http://localhost:43335'

/** The headers of a page of the Hub, once its person has typed the code. */
export async function signIn(client: ApiClient): Promise<Record<string, string>> {
  const access = await app.container.make(Access)
  const response = await client
    .post('/api/session')
    .header('origin', ORIGIN)
    .json({ code: access.createCode() })
  const cookie = String(response.header('set-cookie')).split(';')[0] ?? ''
  return { cookie, origin: ORIGIN }
}
