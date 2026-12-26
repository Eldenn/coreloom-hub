import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { SESSION_COOKIE } from '#app/access/controllers/session-controller'
import { Access } from '#app/access/services/access'
import { Refusal } from '#app/shared/exceptions/refusal'

@inject()
export default class SignedInMiddleware {
  constructor(private access: Access) {}

  handle({ request }: HttpContext, next: NextFn) {
    const token: unknown = request.cookie(SESSION_COOKIE)
    if (typeof token !== 'string' || !this.access.isOpen(token)) {
      throw new Refusal('signed-out', 'Ask for a code in the terminal: coreloom hub unlock')
    }
    return next()
  }
}
