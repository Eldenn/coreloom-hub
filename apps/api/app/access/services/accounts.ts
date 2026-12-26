import { AUTH_APP_ID } from '@coreloom-hub/manifest'
import type { AdministratorRecord } from '#app/access/services/administrator'
import { BACKCHANNEL_LOGOUT_PATH, CALLBACK_PATH } from '#app/access/services/sign-in'
import type { EngineClient, Person } from '#app/shared/engine/engine-client'
import { Refusal } from '#app/shared/exceptions/refusal'

/** The account of the administrator, at Coreloom Auth. */
export class Accounts {
  readonly #administrator: AdministratorRecord
  readonly #engine: EngineClient
  readonly #hubUrl: string

  constructor(administrator: AdministratorRecord, engine: EngineClient, hubUrl: string) {
    this.#administrator = administrator
    this.#engine = engine
    this.#hubUrl = hubUrl
  }

  async #isRunning(): Promise<boolean> {
    const apps = await this.#engine.list()
    return apps.some(({ id, running }) => id === AUTH_APP_ID && running)
  }

  /** Whether an account opens the Hub right now. Otherwise, only a code does. */
  async canSignIn(): Promise<boolean> {
    if (!(await this.#administrator.find())) return false
    return this.#isRunning().catch(() => false)
  }

  async describe(): Promise<{ available: boolean; email: string | null }> {
    const administrator = await this.#administrator.find()
    return { available: await this.#isRunning(), email: administrator?.email ?? null }
  }

  /** Makes someone the administrator: creates their account, or gives it a new password. */
  async save(person: Person): Promise<void> {
    if (!(await this.#isRunning())) {
      throw new Refusal('no-accounts', 'Coreloom Auth is not running')
    }
    const id = await this.#engine.savePerson(person)
    const client = await this.#engine.declare({
      ...{ id: 'coreloom-hub', name: 'Coreloom Hub', url: this.#hubUrl },
      ...{ callback: CALLBACK_PATH, backchannelLogout: BACKCHANNEL_LOGOUT_PATH },
    })
    this.#administrator.save({ person: id, email: person.email, client })
  }
}
