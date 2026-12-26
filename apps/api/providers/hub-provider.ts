import type { ApplicationService } from '@adonisjs/core/types'
import { Access } from '#app/access/services/access'
import { AppRecords } from '#app/apps/services/app-records'
import { Catalog } from '#app/apps/services/catalog'
import { InstalledApps } from '#app/apps/services/installed-apps'
import { openDatabase } from '#app/shared/database/database'
import { EngineClient } from '#app/shared/engine/engine-client'

/** Builds the few objects the Hub is made of, once each. */
export default class HubProvider {
  constructor(protected app: ApplicationService) {}

  register() {
    const { container } = this.app
    container.singleton('hub.database', async () => {
      const { default: env } = await import('#start/env')
      return openDatabase(env.get('HUB_DATABASE'))
    })
    container.singleton(Access, async () => new Access(await container.make('hub.database')))
    container.singleton(InstalledApps, async () => {
      const { default: env } = await import('#start/env')
      const logger = await container.make('logger')
      return new InstalledApps({
        catalog: await Catalog.read(this.app.makePath(env.get('HUB_CATALOG'))),
        engine: new EngineClient(env.get('ENGINE_SOCKET')),
        records: new AppRecords(
          await container.make('hub.database'),
          await container.make('encryption'),
        ),
        port: env.get('HUB_HTTP_PORT'),
        onError: (error) => logger.error({ err: error }, 'The engine refused'),
      })
    })
  }

  async start() {
    // A wrong catalog must stop the Hub now, not at the first click.
    if (this.app.getEnvironment() === 'web') await this.app.container.make(InstalledApps)
  }
}

declare module '@adonisjs/core/types' {
  interface ContainerBindings {
    'hub.database': ReturnType<typeof openDatabase>
  }
}
