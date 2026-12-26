import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { Accounts } from '#app/access/services/accounts'
import { saveAccountInput } from '#app/access/validators/account-input'

@inject()
export default class AccountController {
  constructor(private accounts: Accounts) {}

  show() {
    return this.accounts.describe()
  }

  async update({ request, response }: HttpContext) {
    const { name, ...person } = await request.validateUsing(saveAccountInput)
    await this.accounts.save({ ...person, name: name ?? undefined })
    return response.noContent()
  }
}
