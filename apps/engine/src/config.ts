import { z } from 'zod'

const schema = z.object({
  /** Port of the Hub on the machine. Traefik listens on the same one in its container. */
  HUB_HTTP_PORT: z.coerce.number().int().min(1).max(65_535),
  /** What the engine must remember: which apps are installed. */
  ENGINE_DATA: z.string().default('/data'),
  /** The folder Traefik reads its routes from. */
  ENGINE_ROUTES: z.string().default('/routes'),
  /** The only way in: a file that nothing but the Hub can see. */
  ENGINE_SOCKET: z.string().default('/run/engine/engine.sock'),
})

export type Config = {
  port: number
  dataFolder: string
  routesFolder: string
  socket: string
}

export function readConfig(source: Record<string, string | undefined>): Config {
  const env = schema.parse(source)
  return {
    port: env.HUB_HTTP_PORT,
    dataFolder: env.ENGINE_DATA,
    routesFolder: env.ENGINE_ROUTES,
    socket: env.ENGINE_SOCKET,
  }
}

const DOMAIN = 'coreloom.localhost'
export const HUB_HOST = `hub.${DOMAIN}`
export const HUB_PROJECT = 'coreloom-hub'

export function hostOf(subdomain: string): string {
  return `${subdomain}.${DOMAIN}`
}
