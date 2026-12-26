import { randomBytes } from 'node:crypto'
import { AUTH_APP_ID, type Manifest, subdomainOf } from '@coreloom-hub/manifest'
import type { Settings } from '#app/apps/services/app-records'
import { Refusal } from '#app/shared/exceptions/refusal'

const randomSecret = () => randomBytes(32).toString('hex')

export function urlOf(id: string, port: number): string {
  return `http://${subdomainOf(id)}.coreloom.localhost${port === 80 ? '' : `:${port}`}`
}

/** The value of every setting of an app. A secret made once is never made again. */
export function resolveSettings(
  manifest: Manifest,
  { given, saved = {}, port }: { given: Settings; saved?: Settings; port: number },
): Settings {
  const derived = (from: string, key: string): string => {
    if (from === 'app.url') return urlOf(manifest.id, port)
    // Logto, behind Coreloom Auth, answers there.
    if (from === 'auth.issuer') return `${urlOf(AUTH_APP_ID, port)}/oidc`
    if (from === 'auth.client-id') return manifest.id
    return saved[key] ?? randomSecret()
  }
  return Object.fromEntries(
    manifest.settings.map((setting) => {
      const { key } = setting
      if (setting.type === 'generated') return [key, saved[key] ?? randomSecret()]
      if (setting.type === 'derived') return [key, derived(setting.from, key)]
      const value = given[key]?.trim() ?? ''
      if (setting.required && value === '') {
        throw new Refusal('missing-setting', `${manifest.name} needs ${setting.label.en}`)
      }
      return [key, value]
    }),
  )
}
