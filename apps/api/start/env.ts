import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  HOST: Env.schema.string({ format: 'host' }),
  PORT: Env.schema.number(),
  LOG_LEVEL: Env.schema.enum.optional([
    'fatal',
    'error',
    'warn',
    'info',
    'debug',
    'trace',
    'silent',
  ] as const),
  APP_KEY: Env.schema.string(),
  /** The port of this machine that leads to the Hub, and so to the apps. */
  HUB_HTTP_PORT: Env.schema.number(),
  /** Where the Hub keeps its own data. */
  HUB_DATABASE: Env.schema.string(),
  /** The apps it can install. */
  HUB_CATALOG: Env.schema.string(),
  /** The file the engine listens on. */
  ENGINE_SOCKET: Env.schema.string(),
  /** Set in the image when it is released. */
  HUB_VERSION: Env.schema.string.optional(),
})
