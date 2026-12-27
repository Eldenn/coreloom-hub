import type { ApplicationService } from '@adonisjs/core/types'
import { Access } from '#app/access/services/access'
import { Accounts } from '#app/access/services/accounts'
import { AdministratorRecord } from '#app/access/services/administrator'
import { SignIn } from '#app/access/services/sign-in'
import { AppRecords } from '#app/apps/services/app-records'
import { Catalog } from '#app/apps/services/catalog'
import { InstalledApps } from '#app/apps/services/installed-apps'
import { issuerOn, urlOf } from '#app/apps/services/settings'
import { openDatabase } from '#app/shared/database/database'
import { EngineClient } from '#app/shared/engine/engine-client'

/** Builds the few objects the Hub is made of, once each. */
export default class HubProvider {
  constructor(protected app: ApplicationService) {}

  register() {
    const { container } = this.app
    const readEnv = async () => (await import('#start/env')).default
    const hubUrl = async () => urlOf('coreloom-hub', (await readEnv()).get('HUB_HTTP_PORT'))

    container.singleton('hub.database', async () =>
      openDatabase((await readEnv()).get('HUB_DATABASE')),
    )
    container.singleton(
      EngineClient,
      async () => new EngineClient((await readEnv()).get('ENGINE_SOCKET')),
    )
    container.singleton(Access, async () => new Access(await container.make('hub.database')))
    container.singleton(
      AdministratorRecord,
      async () =>
        new AdministratorRecord(
          await container.make('hub.database'),
          await container.make('encryption'),
        ),
    )
    container.singleton(
      Accounts,
      async () =>
        new Accounts(
          await container.make(AdministratorRecord),
          await container.make(EngineClient),
          await hubUrl(),
        ),
    )
    container.singleton(
      SignIn,
      async () =>
        new SignIn({
          administrator: await container.make(AdministratorRecord),
          issuer: issuerOn((await readEnv()).get('HUB_HTTP_PORT')),
          hubUrl: await hubUrl(),
        }),
    )
    container.singleton(InstalledApps, async () => {
      const env = await readEnv()
      const logger = await container.make('logger')
      const administrator = await container.make(AdministratorRecord)
      return new InstalledApps({
        catalog: await Catalog.read(this.app.makePath(env.get('HUB_CATALOG'))),
        engine: await container.make(EngineClient),
        records: new AppRecords(
          await container.make('hub.database'),
          await container.make('encryption'),
        ),
        port: env.get('HUB_HTTP_PORT'),
        onError: (error) => logger.error({ err: error }, 'The engine refused'),
        onAccountsErased: () => administrator.remove(),
      })
    })
  }

  async start() {
    // A wrong catalog must stop the Hub now, not at the first click.
    if (this.app.getEnvironment() !== 'web') return
    const apps = await this.app.container.make(InstalledApps)
    // The machine may have stopped in the middle of an update. The Hub answers without waiting.
    const logger = await this.app.container.make('logger')
    void apps.recover().catch((err) => logger.error({ err }, 'An update could not be undone'))
  }
}

declare module '@adonisjs/core/types' {
  interface ContainerBindings {
    'hub.database': ReturnType<typeof openDatabase>
  }
}
