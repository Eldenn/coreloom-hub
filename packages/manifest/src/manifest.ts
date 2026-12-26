import semver from 'semver'
import { z } from 'zod'
import { parseYaml, type Result } from './result.ts'

export const AUTH_APP_ID = 'coreloom-auth'

const UNITS = { MB: 1024 ** 2, GB: 1024 ** 3 }

/** Written for people ("512MB"), read in bytes. */
const size = z
  .string()
  .regex(/^[1-9]\d*(MB|GB)$/, 'expected a size such as 512MB or 2GB')
  .transform((text) => Number.parseInt(text, 10) * (text.endsWith('GB') ? UNITS.GB : UNITS.MB))

const text = z.strictObject({ en: z.string().min(1), fr: z.string().min(1) })
const path = z.string().regex(/^\/[\w./-]*$/, 'expected a path such as /health')
const name = z.string().regex(/^[a-z][a-z0-9-]*$/, 'expected lowercase letters, digits and dashes')
const appId = z
  .string()
  .regex(/^coreloom-[a-z][a-z0-9-]*$/, 'expected coreloom-<name>')
  .refine((id) => id !== 'coreloom-hub', 'the Hub does not install itself')
const version = z
  .string()
  .refine((value) => semver.valid(value) === value, 'expected a version such as 1.2.0')
const range = z
  .string()
  .refine((value) => semver.validRange(value) !== null, 'expected a range such as ^1.2.0')

/** What the Hub works out by itself for an app. */
export const DERIVED_VALUES = [
  'app.url',
  'auth.issuer',
  'auth.client-id',
  'auth.client-secret',
] as const

const settingKey = z.string().regex(/^[A-Z][A-Z0-9_]*$/, 'expected a name such as API_KEY')
const setting = z.discriminatedUnion('type', [
  /** A random secret, made once by the Hub. */
  z.strictObject({ key: settingKey, type: z.literal('generated') }),
  z.strictObject({ key: settingKey, type: z.literal('derived'), from: z.enum(DERIVED_VALUES) }),
  /** Asked to the person who installs. A secret is hidden, and stored encrypted. */
  z.strictObject({
    key: settingKey,
    type: z.enum(['text', 'secret']),
    label: text,
    required: z.boolean().default(true),
  }),
])

const manifestSchema = z
  .strictObject({
    schema: z.literal(1),
    id: appId,
    name: z.string().min(1),
    description: text,
    version,
    requires: z.record(appId, range).default({}),
    resources: z.strictObject({ memory: size, disk: size }),
    /** The service of compose.yaml that answers at the address of the app. */
    web: z.strictObject({ service: name, port: z.int().min(1).max(65_535) }),
    health: path,
    /** Present when people sign in to the app with Coreloom Auth. */
    auth: z.strictObject({ callback: path, backchannelLogout: path }).optional(),
    settings: z.array(setting).default([]),
    /** Optional parts: each one starts the services that have it as a profile. */
    features: z.array(z.strictObject({ id: name, name: text, memory: size })).default([]),
    /** Services that hold a PostgreSQL database, and volumes, to save before an update. */
    backup: z
      .strictObject({ databases: z.array(name).default([]), volumes: z.array(name).default([]) })
      .default({ databases: [], volumes: [] }),
  })
  .superRefine((manifest, context) => {
    const refuse = (at: PropertyKey[], message: string) =>
      context.addIssue({ code: 'custom', path: at, message })

    if (manifest.id in manifest.requires) refuse(['requires'], 'an app cannot require itself')
    if (manifest.auth && !(AUTH_APP_ID in manifest.requires)) {
      refuse(['auth'], `needs ${AUTH_APP_ID} in "requires"`)
    }
    manifest.settings.forEach((entry, index) => {
      if (entry.type === 'derived' && entry.from.startsWith('auth.') && !manifest.auth) {
        refuse(['settings', index, 'from'], 'needs an "auth" section')
      }
    })
    const unique = (list: 'settings' | 'features', keys: string[]) => {
      keys.forEach((key, index) => {
        if (keys.indexOf(key) !== index) refuse([list, index], `"${key}" is declared twice`)
      })
    }
    unique(
      'settings',
      manifest.settings.map(({ key }) => key),
    )
    unique(
      'features',
      manifest.features.map(({ id }) => id),
    )
  })

/** What an app says about one of its versions: all the Hub knows of it, with its compose.yaml. */
export type Manifest = z.infer<typeof manifestSchema>

export function parseManifest(source: string): Result<Manifest> {
  return parseYaml(source, manifestSchema)
}

/** The name of an app in its address: "uml" for coreloom-uml. */
export function subdomainOf(id: string): string {
  return id.replace(/^coreloom-/, '')
}
