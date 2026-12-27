import type { DatabaseSync } from 'node:sqlite'
import type { EncryptionService } from '@adonisjs/core/types'
import vine from '@vinejs/vine'

export type Settings = Record<string, string>
export type AppRecord = {
  /** Chosen by someone, rather than installed because another app needs it. */
  requested: boolean
  settings: Settings
  /** The optional parts that were chosen. */
  features: string[]
}

const settingsOutput = vine.create(vine.record(vine.string()))
const featuresOutput = vine.create(vine.array(vine.string()))

/**
 * What the Hub knows of an app beyond Docker. It stays as long as the data of the app does, even once
 * uninstalled: that data can only be opened with the secrets it was created with.
 */
export class AppRecords {
  readonly #database: DatabaseSync
  readonly #encryption: EncryptionService

  constructor(database: DatabaseSync, encryption: EncryptionService) {
    this.#database = database
    this.#encryption = encryption
  }

  async find(id: string): Promise<AppRecord | undefined> {
    const row = this.#database
      .prepare('SELECT requested, settings, features FROM apps WHERE id = ?')
      .get(id)
    if (!row) return undefined
    const settings: unknown = this.#encryption.decrypt(String(row.settings), id)
    // The key changed: going on would give the app new secrets, and lock it out of its own data.
    if (settings === null) throw new Error(`The settings of ${id} cannot be read with this key`)
    return {
      requested: row.requested === 1,
      settings: await settingsOutput.validate(settings),
      features: await featuresOutput.validate(JSON.parse(String(row.features))),
    }
  }

  save(id: string, { requested, settings, features }: AppRecord): void {
    this.#database
      .prepare(
        'INSERT OR REPLACE INTO apps (id, requested, settings, features) VALUES (?, ?, ?, ?)',
      )
      .run(
        id,
        requested ? 1 : 0,
        this.#encryption.encrypt(settings, { purpose: id }),
        JSON.stringify(features),
      )
  }

  remove(id: string): void {
    this.#database.prepare('DELETE FROM apps WHERE id = ?').run(id)
  }

  requested(): Set<string> {
    const rows = this.#database.prepare('SELECT id FROM apps WHERE requested = 1').all()
    return new Set(rows.map(({ id }) => String(id)))
  }
}
