import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { Access, CODE_LIFETIME_MINUTES } from '#app/access/services/access'

export default class HubUnlock extends BaseCommand {
  static commandName = 'hub:unlock'
  static description = 'Give a code that opens the Hub, once'
  static options: CommandOptions = { startApp: true }

  async run() {
    const access = await this.app.container.make(Access)
    console.log(`Code: ${access.createCode()} (works once, for ${CODE_LIFETIME_MINUTES} minutes)`)
  }
}
