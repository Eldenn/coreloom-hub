import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { InstalledApps } from '#app/apps/services/installed-apps'
import { uninstallInput } from '#app/apps/validators/apps-input'

@inject()
export default class AppsController {
  constructor(private apps: InstalledApps) {}

  index() {
    return this.apps.list()
  }

  plan({ params }: HttpContext) {
    return this.apps.plan(params.id)
  }

  async start({ params, response }: HttpContext) {
    await this.apps.start(params.id)
    return response.noContent()
  }

  async stop({ params, response }: HttpContext) {
    await this.apps.stop(params.id)
    return response.noContent()
  }

  async destroy({ params, request, response }: HttpContext) {
    await this.apps.uninstall(params.id, await request.validateUsing(uninstallInput))
    return response.noContent()
  }
}
