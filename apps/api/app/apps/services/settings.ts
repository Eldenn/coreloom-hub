import { randomBytes } from 'node:crypto'
import { AUTH_APP_ID, type Manifest, subdomainOf } from '@coreloom-hub/manifest'
import type { Settings } from '#app/apps/services/app-records'
import type { Credentials } from '#app/shared/engine/engine-client'
import { Refusal } from '#app/shared/exceptions/refusal'

const randomSecret = () => randomBytes(32).toString('hex')

export function urlOf(id: string, port: number): string {
  return `http://${subdomainOf(id)}.coreloom.localhost${port === 80 ? '' : `:${port}`}`
}

export function issuerOn(port: number): string {
  // Logto, behind Coreloom Auth, answers there.
  return `${urlOf(AUTH_APP_ID, port)}/oidc`
}

/**
 * The value of every setting of an app. A secret made once is never made again. The credentials are
 * only known once Coreloom Auth has them: until then, they are left empty.
 */
export function resolveSettings(
  manifest: Manifest,
  {
    given,
    saved = {},
    port,
    credentials = { clientId: '', clientSecret: '' },
  }: {
    given: Settings
    saved?: Settings | undefined
    port: number
    credentials?: Credentials | undefined
  },
): Settings {
  const derived = (from: string): string => {
    if (from === 'app.url') return urlOf(manifest.id, port)
    if (from === 'auth.issuer') return issuerOn(port)
    return from === 'auth.client-id' ? credentials.clientId : credentials.clientSecret
  }
  return Object.fromEntries(
    manifest.settings.map((setting) => {
      const { key } = setting
      if (setting.type === 'generated') return [key, saved[key] ?? randomSecret()]
      if (setting.type === 'derived') return [key, derived(setting.from)]
      const value = given[key]?.trim() ?? ''
      if (setting.required && value === '') {
        throw new Refusal('missing-setting', `${manifest.name} needs ${setting.label.en}`)
      }
      return [key, value]
    }),
  )
}
