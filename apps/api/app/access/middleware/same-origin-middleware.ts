import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { Refusal } from '#app/shared/exceptions/refusal'

/**
 * To a browser, auth.coreloom.localhost and hub.coreloom.localhost are the same site: the session
 * cookie would come along with a request made by a page of an installed app.
 */
export default class SameOriginMiddleware {
  handle({ request }: HttpContext, next: NextFn) {
    if (request.method() === 'GET' || request.method() === 'HEAD') return next()
    const origin = URL.parse(request.header('origin') ?? '')
    if (origin === null || origin.host !== request.header('host')) {
      throw new Refusal('other-site', 'Only the pages of the Hub may ask for this')
    }
    return next()
  }
}
