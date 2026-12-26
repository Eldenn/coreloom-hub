// What an app may ask Docker. Everything is refused unless it is listed here: a list of forbidden
// options would let through the ones nobody thought of, or that Docker adds later.
import { z } from 'zod'
import type { Manifest } from './manifest.ts'
import { parseYaml, type Result } from './result.ts'

const VARIABLE = /\$\{([A-Z][A-Z0-9_]*)\}/g
const NAME = /^[a-z][a-z0-9-]*$/

/** Text that Compose must read as it is written: a `$` could turn it into anything. */
const literal = z.string().refine((value) => !value.includes('$'), 'variables are not allowed here')
/** Text that may hold the settings of the manifest, as `${KEY}`. `$$` is a plain dollar. */
const withSettings = z
  .string()
  .refine(
    (value) => !value.replaceAll('$$', '').replace(VARIABLE, '').includes('$'),
    'only settings of the manifest are allowed, in braces; write $$ for a dollar',
  )
const command = z.union([withSettings, z.array(withSettings)])
const duration = literal.regex(/^(\d+(ms|s|m|h))+$/, 'expected a duration such as 5s')
const name = z.string().regex(NAME, 'expected lowercase letters, digits and dashes')
const bytes = literal.regex(/^\d+[bkmg]?$/i, 'expected a size such as 512m')

/** `volume:/folder`, never a folder of the machine. */
const mount = literal.regex(
  /^[a-z][a-z0-9-]*:\/[^:]*(:(ro|rw))?$/,
  'only volumes of the app are allowed, as name:/folder',
)

const service = z.strictObject({
  // The fingerprint names one exact image: a tag can be moved to another.
  image: literal.regex(
    /^[a-z0-9][a-z0-9./_-]*(:[\w][\w.-]*)?@sha256:[a-f0-9]{64}$/,
    'expected an image with its fingerprint: name:tag@sha256:…',
  ),
  command: command.optional(),
  entrypoint: command.optional(),
  environment: z
    .record(
      z.string().regex(/^[A-Za-z_]\w*$/, 'expected the name of a variable'),
      z.union([withSettings, z.number(), z.boolean()]),
    )
    .optional(),
  depends_on: z
    .union([
      z.array(name),
      z.record(
        name,
        z.strictObject({
          condition: z.enum([
            'service_started',
            'service_healthy',
            'service_completed_successfully',
          ]),
          required: z.boolean().optional(),
        }),
      ),
    ])
    .optional(),
  healthcheck: z
    .strictObject({
      test: command,
      interval: duration.optional(),
      timeout: duration.optional(),
      start_period: duration.optional(),
      retries: z.int().positive().optional(),
    })
    .optional(),
  volumes: z.array(mount).optional(),
  tmpfs: z.array(literal.startsWith('/')).optional(),
  profiles: z.array(name).optional(),
  restart: z
    .union([z.enum(['no', 'always', 'unless-stopped']), literal.regex(/^on-failure(:\d+)?$/)])
    .optional(),
  user: literal.optional(),
  working_dir: literal.startsWith('/').optional(),
  init: z.boolean().optional(),
  read_only: z.boolean().optional(),
  stop_grace_period: duration.optional(),
  shm_size: bytes.optional(),
  mem_limit: bytes.optional(),
  cap_drop: z.array(literal).optional(),
  security_opt: z.array(z.literal('no-new-privileges:true')).optional(),
})

const composeSchema = z.strictObject({
  services: z.record(name, service),
  /** Always the Hub's own kind: a driver with options can mount a folder of the machine. */
  volumes: z.record(name, z.union([z.null(), z.strictObject({})])).default({}),
})

export type Compose = z.infer<typeof composeSchema>

function variablesOf(value: unknown): string[] {
  if (typeof value === 'string') {
    return [...value.replaceAll('$$', '').matchAll(VARIABLE)].flatMap(([, key]) => key ?? [])
  }
  if (typeof value !== 'object' || value === null) return []
  return Object.values(value).flatMap(variablesOf)
}

/** What Compose would only find once the app is being installed, on someone's machine. */
function mismatches(manifest: Manifest, compose: Compose): string[] {
  const problems: string[] = []
  const expect = (condition: boolean, problem: string) => {
    if (!condition) problems.push(problem)
  }
  const { services, volumes } = compose
  const features = new Set(manifest.features.map(({ id }) => id))
  const settings = new Set(manifest.settings.map(({ key }) => key))
  const used = new Set(variablesOf(services))

  const web = services[manifest.web.service]
  expect(web !== undefined, `web.service: compose.yaml has no service "${manifest.web.service}"`)
  expect(!web?.profiles?.length, 'web.service: the web service cannot be optional')
  for (const database of manifest.backup.databases) {
    expect(database in services, `backup.databases: compose.yaml has no service "${database}"`)
  }
  for (const volume of manifest.backup.volumes) {
    expect(volume in volumes, `backup.volumes: compose.yaml has no volume "${volume}"`)
  }
  for (const [id, { depends_on = [], profiles = [], volumes: mounts = [] }] of Object.entries(
    services,
  )) {
    const needed = Array.isArray(depends_on) ? depends_on : Object.keys(depends_on)
    for (const other of needed) {
      expect(other in services, `services.${id}.depends_on: there is no service "${other}"`)
    }
    for (const mounted of mounts) {
      const [volume = ''] = mounted.split(':')
      expect(volume in volumes, `services.${id}.volumes: "${volume}" is missing from "volumes"`)
    }
    for (const profile of profiles) {
      expect(features.has(profile), `services.${id}.profiles: no feature is called "${profile}"`)
    }
  }
  const profiles = new Set(Object.values(services).flatMap(({ profiles = [] }) => profiles))
  for (const id of features) {
    expect(profiles.has(id), `features: no service has the profile "${id}"`)
  }
  for (const key of used) expect(settings.has(key), `\${${key}} is not a setting of the manifest`)
  for (const key of settings) expect(used.has(key), `settings: compose.yaml never uses ${key}`)
  return problems
}

/**
 * Checks the compose.yaml of an app. Docker must be given the returned value, never the original
 * text: it could read there something that was not checked here.
 */
export function parseCompose(source: string, manifest: Manifest): Result<Compose> {
  const compose = parseYaml(source, composeSchema)
  if (!compose.ok) return compose
  const problems = mismatches(manifest, compose.value)
  return problems.length > 0 ? { ok: false, problems } : compose
}
