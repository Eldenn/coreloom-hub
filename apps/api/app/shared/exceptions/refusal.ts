import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'

const STATUS = {
  'signed-out': 401,
  'wrong-code': 401,
  'other-site': 403,
  'unknown-app': 404,
  'no-accounts': 409,
  busy: 409,
  'not-ready': 409,
  required: 409,
  unfinished: 409,
  'missing-setting': 422,
  'weak-password': 422,
  'engine-failed': 502,
  'engine-unreachable': 503,
} as const

export type Reason = keyof typeof STATUS

/** Something the Hub will not do. The web app puts `reason` into words, in the person's language. */
export class Refusal extends Exception {
  readonly reason: Reason

  constructor(reason: Reason, message: string) {
    super(message, { status: STATUS[reason] })
    this.reason = reason
  }

  handle(error: this, { response }: HttpContext) {
    response.status(error.status).send({ reason: error.reason, message: error.message })
  }
}
