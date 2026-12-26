import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { type Manifest, parseManifest } from '@coreloom-hub/manifest'

/** Writes a file so that nobody ever reads half of it. */
export async function writeWhole(file: string, content: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(`${file}.new`, content)
  await rename(`${file}.new`, file)
}

/** The apps installed on this machine: one manifest each, and never a setting. */
export class Registry {
  readonly #folder: string

  constructor(dataFolder: string) {
    this.#folder = path.join(dataFolder, 'apps')
  }

  #file(id: string): string {
    return path.join(this.#folder, `${id}.yaml`)
  }

  async list(): Promise<Manifest[]> {
    await mkdir(this.#folder, { recursive: true })
    const files = (await readdir(this.#folder)).filter((file) => file.endsWith('.yaml'))
    return Promise.all(
      files.sort().map(async (file) => {
        const manifest = parseManifest(await readFile(path.join(this.#folder, file), 'utf8'))
        if (!manifest.ok) throw new Error(`${file}: ${manifest.problems.join('; ')}`)
        return manifest.value
      }),
    )
  }

  add(id: string, source: string): Promise<void> {
    return writeWhole(this.#file(id), source)
  }

  remove(id: string): Promise<void> {
    return rm(this.#file(id), { force: true })
  }
}
