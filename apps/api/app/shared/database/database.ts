import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** Each one runs once, in order. Never change one that was released: add another. */
const MIGRATIONS = [
  `CREATE TABLE codes (hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL) STRICT;
   CREATE TABLE sessions (hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL) STRICT;
   CREATE TABLE apps (
     id TEXT PRIMARY KEY,
     requested INTEGER NOT NULL,
     settings TEXT NOT NULL
   ) STRICT;`,
  // Who signed in with their account, and the session it belongs to at Coreloom Auth.
  `ALTER TABLE sessions ADD COLUMN person TEXT;
   ALTER TABLE sessions ADD COLUMN sid TEXT;
   ALTER TABLE sessions ADD COLUMN id_token TEXT;
   CREATE TABLE administrator (
     only_one INTEGER PRIMARY KEY CHECK (only_one = 1),
     person TEXT NOT NULL,
     email TEXT NOT NULL,
     client TEXT NOT NULL
   ) STRICT;`,
  // The optional parts of an app, to start them again with its next version.
  `ALTER TABLE apps ADD COLUMN features TEXT NOT NULL DEFAULT '[]';`,
]

/** The Hub's own data, in one file. The `coreloom` command writes to it too, from its own process. */
export function openDatabase(file: string): DatabaseSync {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true })
  const database = new DatabaseSync(file, { timeout: 5000 })
  database.exec('PRAGMA journal_mode = WAL')
  database.exec('BEGIN IMMEDIATE')
  const done = Number(database.prepare('PRAGMA user_version').get()?.user_version)
  for (const migration of MIGRATIONS.slice(done)) database.exec(migration)
  database.exec(`PRAGMA user_version = ${Math.max(done, MIGRATIONS.length)}`)
  database.exec('COMMIT')
  return database
}
