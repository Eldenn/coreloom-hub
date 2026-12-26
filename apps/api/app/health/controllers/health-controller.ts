import type { HttpContext } from '@adonisjs/core/http'
import env from '#start/env'

export default class HealthController {
  handle({ response }: HttpContext) {
    return response.ok({ status: 'ok', version: env.get('HUB_VERSION', 'development') })
  }
}
