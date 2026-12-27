// What makes an update safe: the data as it was, and the list of what is not finished. Both outlive
// the engine, so that even a power cut in the middle can be undone.
import { readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { HUB_PROJECT } from './config.ts'
import type { Docker } from './docker.ts'
import { writeWhole } from './registry.ts'

const entriesSchema = z.record(
  z.string(),
  z.strictObject({
    /** The version to put back. */
    previous: z.string(),
    /** Whether its data was copied to the end. Until then, the original was not touched. */
    copied: z.boolean(),
  }),
)
type Entries = z.infer<typeof entriesSchema>

/**
 * The apps whose update is not finished. One file for all of them: several apps can change together,
 * and removing it finishes them all at once.
 */
export class Journal {
  readonly #file: string

  constructor(dataFolder: string) {
    this.#file = path.join(dataFolder, 'updates.json')
  }

  async read(): Promise<Entries> {
    const content = await readFile(this.#file, 'utf8').catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return '{}'
      throw error
    })
    return entriesSchema.parse(JSON.parse(content))
  }

  async write(id: string, entry: Entries[string]): Promise<void> {
    await writeWhole(this.#file, JSON.stringify({ ...(await this.read()), [id]: entry }))
  }

  async remove(id: string): Promise<void> {
    const { [id]: _removed, ...others } = await this.read()
    if (Object.keys(others).length === 0) await this.clear()
    else await writeWhole(this.#file, JSON.stringify(others))
  }

  clear(): Promise<void> {
    return rm(this.#file, { force: true })
  }
}

const LABEL = 'coreloom.copy'
const SUFFIX = '.before-update'
/** Just enough to read the files of anyone, and to give them back to their owner. */
const CAPABILITIES = ['CHOWN', 'DAC_OVERRIDE', 'FOWNER']
const COPY = 'find /to -mindepth 1 -maxdepth 1 -exec rm -rf {} + && cp -a /from/. /to/'

/** Copies of the volumes of an app, each in a volume of its own. The app must be stopped. */
export class Copies {
  readonly #docker: Docker

  constructor(docker: Docker) {
    this.#docker = docker
  }

  async #list(filter: string): Promise<string[]> {
    const names = await this.#docker(['volume', 'ls', '--quiet', '--filter', `label=${filter}`])
    return names.split('\n').filter(Boolean)
  }

  #volumesOf(id: string): Promise<string[]> {
    return this.#list(`com.docker.compose.project=${id}`)
  }

  async #copy(from: string, to: string): Promise<void> {
    // The image of the engine itself: it is there already.
    const image = await this.#docker([
      ...['inspect', '--format', '{{.Config.Image}}', `${HUB_PROJECT}-engine-1`],
    ])
    await this.#docker([
      ...['run', '--rm', '--network', 'none', '--read-only', '--cap-drop', 'ALL'],
      ...CAPABILITIES.flatMap((capability) => ['--cap-add', capability]),
      ...['--security-opt', 'no-new-privileges:true'],
      ...['--volume', `${from}:/from:ro`, '--volume', `${to}:/to`],
      ...['--entrypoint', 'sh', image, '-c', COPY],
    ])
  }

  async make(id: string): Promise<void> {
    await this.remove(id)
    for (const volume of await this.#volumesOf(id)) {
      const copy = `${volume}${SUFFIX}`
      await this.#docker(['volume', 'create', '--label', `${LABEL}=${id}`, copy])
      await this.#copy(volume, copy)
    }
  }

  async putBack(id: string): Promise<void> {
    for (const copy of await this.#list(`${LABEL}=${id}`)) {
      await this.#copy(copy, copy.slice(0, -SUFFIX.length))
    }
  }

  /** The volumes the new version brought: a second try must not find them half filled. */
  async removeNew(id: string): Promise<void> {
    const copies = new Set(await this.#list(`${LABEL}=${id}`))
    for (const volume of await this.#volumesOf(id)) {
      if (!copies.has(`${volume}${SUFFIX}`)) await this.#docker(['volume', 'rm', volume])
    }
  }

  /** The copies of one app, or all of them. */
  async remove(id?: string): Promise<void> {
    const copies = await this.#list(id === undefined ? LABEL : `${LABEL}=${id}`)
    if (copies.length > 0) await this.#docker(['volume', 'rm', ...copies])
  }
}
