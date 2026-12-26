import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { Access, SESSION_LIFETIME_HOURS } from '#app/access/services/access'
import { Accounts } from '#app/access/services/accounts'
import { type PendingSignIn, SignIn } from '#app/access/services/sign-in'
import { openSessionInput } from '#app/access/validators/session-input'
import { Refusal } from '#app/shared/exceptions/refusal'

export const SESSION_COOKIE = 'hub_session'
const PENDING_COOKIE = 'hub_sign_in'
const PENDING_LIFETIME_SECONDS = 600

function isPending(value: unknown): value is PendingSignIn {
  const fields = Object(value)
  return ['state', 'nonce', 'codeVerifier'].every((key) => typeof fields[key] === 'string')
}

@inject()
export default class SessionController {
  constructor(
    private access: Access,
    private accounts: Accounts,
    private signIn: SignIn,
  ) {}

  #keep(response: HttpContext['response'], token: string) {
    response.cookie(SESSION_COOKIE, token, { maxAge: SESSION_LIFETIME_HOURS * 3600 })
  }

  /** For someone who is not in yet: how they can get in. */
  async show() {
    return { account: await this.accounts.canSignIn() }
  }

  async store({ request, response }: HttpContext) {
    const { code } = await request.validateUsing(openSessionInput)
    const token = this.access.open(code)
    if (token === undefined) throw new Refusal('wrong-code', 'This code is wrong or has expired')
    this.#keep(response, token)
    return response.noContent()
  }

  /** Leaves for the sign-in page of Coreloom Auth. */
  async login({ response, logger }: HttpContext) {
    try {
      const { url, pending } = await this.signIn.start()
      response.encryptedCookie(PENDING_COOKIE, pending, {
        maxAge: PENDING_LIFETIME_SECONDS,
        // The browser comes back from another address.
        sameSite: 'lax',
      })
      return response.redirect(url)
    } catch (error) {
      logger.error({ err: error }, 'could not leave for Coreloom Auth')
      return response.redirect('/?sign_in=failed')
    }
  }

  async callback({ request, response, logger }: HttpContext) {
    const pending: unknown = request.encryptedCookie(PENDING_COOKIE)
    response.clearCookie(PENDING_COOKIE)
    if (!isPending(pending)) return response.redirect('/?sign_in=expired')
    try {
      const signedIn = await this.signIn.finish(request.parsedUrl.query ?? '', pending)
      if (!signedIn) return response.redirect('/?sign_in=refused')
      this.#keep(response, this.access.openFor(signedIn))
      return response.redirect('/')
    } catch (error) {
      logger.error({ err: error }, 'sign-in with Coreloom Auth failed')
      return response.redirect('/?sign_in=failed')
    }
  }

  /** Answers with the address to open to sign out everywhere, for someone who used their account. */
  async destroy({ request, response, logger }: HttpContext) {
    const token: unknown = request.cookie(SESSION_COOKIE)
    const idToken = typeof token === 'string' ? this.access.close(token) : undefined
    response.clearCookie(SESSION_COOKIE)
    if (idToken === undefined) return { redirectTo: null }
    try {
      return { redirectTo: await this.signIn.signOutUrl(idToken) }
    } catch (error) {
      // The person asked to leave the Hub: that must work even while Coreloom Auth is down.
      logger.error({ err: error }, 'could not build the sign-out address')
      return { redirectTo: null }
    }
  }

  /** Called by Coreloom Auth itself, when someone signs out of any app. */
  async backchannelLogout({ request, response, logger }: HttpContext) {
    response.header('cache-control', 'no-store')
    try {
      const { person, sid } = await this.signIn.readLogoutToken(
        String(request.input('logout_token')),
      )
      this.access.closeFor(person, sid)
      return response.noContent()
    } catch (error) {
      logger.warn({ err: error }, 'refused to close sessions')
      return response.badRequest({ message: 'Invalid logout token' })
    }
  }
}
