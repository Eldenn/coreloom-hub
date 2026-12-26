import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { Access, SESSION_LIFETIME_HOURS } from '#app/access/services/access'
import { openSessionInput } from '#app/access/validators/session-input'
import { Refusal } from '#app/shared/exceptions/refusal'

export const SESSION_COOKIE = 'hub_session'

@inject()
export default class SessionController {
  constructor(private access: Access) {}

  async store({ request, response }: HttpContext) {
    const { code } = await request.validateUsing(openSessionInput)
    const token = this.access.open(code)
    if (token === undefined) throw new Refusal('wrong-code', 'This code is wrong or has expired')
    response.cookie(SESSION_COOKIE, token, { maxAge: SESSION_LIFETIME_HOURS * 3600 })
    return response.noContent()
  }

  destroy({ request, response }: HttpContext) {
    const token: unknown = request.cookie(SESSION_COOKIE)
    if (typeof token === 'string') this.access.close(token)
    response.clearCookie(SESSION_COOKIE)
    return response.noContent()
  }
}
