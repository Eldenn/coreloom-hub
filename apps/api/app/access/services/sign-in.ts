import { createRemoteJWKSet, jwtVerify } from 'jose'
import * as oidc from 'openid-client'
import type { SignedIn } from '#app/access/services/access'
import type { AdministratorRecord } from '#app/access/services/administrator'
import type { Credentials } from '#app/shared/engine/engine-client'

const LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout'

export const CALLBACK_PATH = '/api/session/callback'
export const BACKCHANNEL_LOGOUT_PATH = '/api/session/backchannel-logout'

/** What must be remembered between leaving for Coreloom Auth and coming back. */
export type PendingSignIn = { state: string; nonce: string; codeVerifier: string }

type Options = {
  administrator: AdministratorRecord
  issuer: string
  /** The address of the Hub, for browsers. */
  hubUrl: string
}

/** Recognizes the administrator with Coreloom Auth, as any other app does. */
export class SignIn {
  readonly #administrator: AdministratorRecord
  readonly #issuer: URL
  readonly #hubUrl: string
  #known: { client: Credentials; configuration: oidc.Configuration } | undefined

  constructor({ administrator, issuer, hubUrl }: Options) {
    this.#administrator = administrator
    this.#issuer = new URL(issuer)
    this.#hubUrl = hubUrl
  }

  /** Read at the first sign-in: the Hub starts and works while Coreloom Auth is not there. */
  async #configuration(): Promise<oidc.Configuration> {
    const client = (await this.#administrator.find())?.client
    if (!client) throw new Error('The Hub has no administrator yet')
    if (
      this.#known?.client.clientId !== client.clientId ||
      this.#known.client.clientSecret !== client.clientSecret
    ) {
      const configuration = await oidc.discovery(
        this.#issuer,
        client.clientId,
        undefined,
        oidc.ClientSecretBasic(client.clientSecret),
        // The library refuses plain HTTP; a local installation has nothing else.
        this.#issuer.protocol === 'http:' ? { execute: [oidc.allowInsecureRequests] } : undefined,
      )
      this.#known = { client, configuration }
    }
    return this.#known.configuration
  }

  get #callbackUrl(): URL {
    return new URL(CALLBACK_PATH, this.#hubUrl)
  }

  async start(): Promise<{ url: string; pending: PendingSignIn }> {
    const pending = {
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
      codeVerifier: oidc.randomPKCECodeVerifier(),
    }
    const url = oidc.buildAuthorizationUrl(await this.#configuration(), {
      redirect_uri: this.#callbackUrl.href,
      scope: 'openid profile email',
      ...{ state: pending.state, nonce: pending.nonce },
      code_challenge: await oidc.calculatePKCECodeChallenge(pending.codeVerifier),
      code_challenge_method: 'S256',
    })
    return { url: url.href, pending }
  }

  /** Who came back, or nothing when it is not the administrator. */
  async finish(query: string, pending: PendingSignIn): Promise<SignedIn | undefined> {
    const url = this.#callbackUrl
    url.search = query
    const tokens = await oidc.authorizationCodeGrant(await this.#configuration(), url, {
      expectedState: pending.state,
      expectedNonce: pending.nonce,
      pkceCodeVerifier: pending.codeVerifier,
    })
    const claims = tokens.claims()
    if (!claims || !tokens.id_token) throw new Error('Coreloom Auth returned no ID token')
    if (claims.sub !== (await this.#administrator.find())?.person) return undefined
    const sid = typeof claims.sid === 'string' ? claims.sid : null
    return { person: claims.sub, sid, idToken: tokens.id_token }
  }

  /** The address that also closes the session at Coreloom Auth, and so in every app. */
  async signOutUrl(idToken: string): Promise<string> {
    return oidc.buildEndSessionUrl(await this.#configuration(), {
      id_token_hint: idToken,
      post_logout_redirect_uri: this.#hubUrl,
    }).href
  }

  /** Checks that a request to close sessions comes from Coreloom Auth, and says which ones. */
  async readLogoutToken(token: string): Promise<{ person: string; sid: string | null }> {
    const configuration = await this.#configuration()
    const { issuer, jwks_uri } = configuration.serverMetadata()
    if (!jwks_uri) throw new Error('Coreloom Auth publishes no signing keys')
    const { payload } = await jwtVerify(token, createRemoteJWKSet(new URL(jwks_uri)), {
      issuer,
      audience: configuration.clientMetadata().client_id,
      requiredClaims: ['iat', 'jti', 'sub', 'events'],
      maxTokenAge: '5 minutes',
      clockTolerance: 30,
    })
    const { sub, sid, events } = payload
    const isLogout = typeof events === 'object' && events !== null && LOGOUT_EVENT in events
    // A nonce means an ID token, which the browser has seen: it must not close anything.
    if (!sub || !isLogout || 'nonce' in payload) throw new Error('Not a logout token')
    return { person: sub, sid: typeof sid === 'string' ? sid : null }
  }
}
