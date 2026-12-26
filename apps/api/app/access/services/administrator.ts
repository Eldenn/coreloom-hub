import type { DatabaseSync } from 'node:sqlite'
import type { EncryptionService } from '@adonisjs/core/types'
import vine from '@vinejs/vine'
import type { Credentials } from '#app/shared/engine/engine-client'

const PURPOSE = 'administrator'
const clientOutput = vine.create({ clientId: vine.string(), clientSecret: vine.string() })

export type Administrator = {
  /** Their id at Coreloom Auth. An email can change hands: it only serves to name them. */
  person: string
  email: string
  /** The Hub, as Coreloom Auth knows it. */
  client: Credentials
}

/** The one account that may use the Hub. */
export class AdministratorRecord {
  readonly #database: DatabaseSync
  readonly #encryption: EncryptionService

  constructor(database: DatabaseSync, encryption: EncryptionService) {
    this.#database = database
    this.#encryption = encryption
  }

  async find(): Promise<Administrator | undefined> {
    const row = this.#database.prepare('SELECT person, email, client FROM administrator').get()
    if (!row) return undefined
    const client: unknown = this.#encryption.decrypt(String(row.client), PURPOSE)
    return {
      ...{ person: String(row.person), email: String(row.email) },
      client: await clientOutput.validate(client),
    }
  }

  save({ person, email, client }: Administrator): void {
    this.#database
      .prepare(
        'INSERT OR REPLACE INTO administrator (only_one, person, email, client) VALUES (1, ?, ?, ?)',
      )
      .run(person, email, this.#encryption.encrypt(client, { purpose: PURPOSE }))
  }

  remove(): void {
    this.#database.exec('DELETE FROM administrator')
  }
}
