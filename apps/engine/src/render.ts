import type { Compose } from '@coreloom-hub/manifest'

/** The value of each setting, by its key. */
export type Settings = Readonly<Record<string, string>>

function fill(text: string, settings: Settings): string {
  // `$$` is matched too, so that the second dollar of "$${KEY}" never starts a variable.
  return text.replace(/\$\$|\$\{([A-Z][A-Z0-9_]*)\}/g, (match, key: string | undefined) => {
    if (key === undefined) return match
    const value = settings[key]
    if (value === undefined) throw new Error(`The setting ${key} has no value`)
    // Compose reads dollars once more: they must reach the app as they were given.
    return value.replaceAll('$', '$$$$')
  })
}

function fillAll<Value>(value: Value, settings: Settings): Value
function fillAll(value: unknown, settings: Settings): unknown {
  if (typeof value === 'string') return fill(value, settings)
  if (Array.isArray(value)) return value.map((item) => fillAll(item, settings))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, fillAll(item, settings)]),
  )
}

/** Services that do one thing and stop, such as a migration: they must not be started again. */
function oneShots({ services }: Compose): Set<string> {
  return new Set(
    Object.values(services).flatMap(({ depends_on = {} }) =>
      Array.isArray(depends_on)
        ? []
        : Object.entries(depends_on)
            .filter(([, { condition }]) => condition === 'service_completed_successfully')
            .map(([id]) => id),
    ),
  )
}

/**
 * The file given to Docker, on its standard input: with the settings in it, it is never written on
 * the disk, and no setting becomes a variable of the Docker command itself.
 */
export function renderCompose(app: string, compose: Compose, settings: Settings): string {
  const stopping = oneShots(compose)
  const services = Object.entries(compose.services).map(([id, service]) => [
    id,
    {
      security_opt: ['no-new-privileges:true'],
      // Containers come back by themselves when the machine restarts, even without the Hub.
      restart: stopping.has(id) ? 'no' : 'unless-stopped',
      ...fillAll(service, settings),
      labels: { 'coreloom.app': app },
      logging: { driver: 'json-file', options: { 'max-size': '10m', 'max-file': '3' } },
    },
  ])
  return JSON.stringify({ services: Object.fromEntries(services), volumes: compose.volumes })
}
