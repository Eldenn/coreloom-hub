import { createHash, randomBytes, randomInt } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

const MINUTE = 60_000
export const CODE_LIFETIME_MINUTES = 15
export const SESSION_LIFETIME_HOURS = 12

// Without the letters and digits that look alike.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const CODE_LENGTH = 8

const hashOf = (secret: string) => createHash('sha256').update(secret).digest('hex')

/** Who may use the Hub: whoever can read a code in the terminal of this machine. */
export class Access {
  readonly #database: DatabaseSync

  constructor(database: DatabaseSync) {
    this.#database = database
  }

  /** A code to type once. It replaces the previous one. */
  createCode(): string {
    const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)])
    this.#database.exec('DELETE FROM codes')
    this.#database
      .prepare('INSERT INTO codes (hash, expires_at) VALUES (?, ?)')
      .run(hashOf(code.join('')), Date.now() + CODE_LIFETIME_MINUTES * MINUTE)
    return `${code.slice(0, 4).join('')}-${code.slice(4).join('')}`
  }

  /** Trades a code for a session. Nothing when the code is wrong, old, or used. */
  open(code: string): string | undefined {
    const typed = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
    const { changes } = this.#database
      .prepare('DELETE FROM codes WHERE hash = ? AND expires_at > ?')
      .run(hashOf(typed), Date.now())
    if (Number(changes) === 0) return undefined

    const token = randomBytes(32).toString('base64url')
    this.#database.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now())
    this.#database
      .prepare('INSERT INTO sessions (hash, expires_at) VALUES (?, ?)')
      .run(hashOf(token), Date.now() + SESSION_LIFETIME_HOURS * 60 * MINUTE)
    return token
  }

  isOpen(token: string): boolean {
    const session = this.#database
      .prepare('SELECT 1 FROM sessions WHERE hash = ? AND expires_at > ?')
      .get(hashOf(token), Date.now())
    return session !== undefined
  }

  close(token: string): void {
    this.#database.prepare('DELETE FROM sessions WHERE hash = ?').run(hashOf(token))
  }
}
