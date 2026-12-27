import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { type Choices, InstalledApps } from '#app/apps/services/installed-apps'
import { installInput } from '#app/apps/validators/apps-input'

@inject()
export default class InstallationController {
  constructor(private apps: InstalledApps) {}

  show() {
    return { installation: this.apps.installation }
  }

  async store({ params, request, response }: HttpContext) {
    const { apps = {} } = await request.validateUsing(installInput)
    const choices: Choices = Object.fromEntries(
      Object.entries(apps).map(([id, { settings = {}, features }]) => [
        id,
        {
          features,
          // The body parser turns an empty field into null.
          settings: Object.fromEntries(
            Object.entries(settings).map(([key, value]) => [key, value ?? '']),
          ),
        },
      ]),
    )
    await this.apps.install(params.id, choices)
    return response.accepted(this.show())
  }

  async recover({ response }: HttpContext) {
    await this.apps.recover()
    return response.noContent()
  }
}
