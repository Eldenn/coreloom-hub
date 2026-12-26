import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  checkCatalog,
  type Manifest,
  parseCompose,
  parseManifest,
  versionsOf,
} from '@coreloom-hub/manifest'
import semver from 'semver'

/** The two files an app publishes with a version, as they are given to the engine. */
export type Release = { manifest: string; compose: string }

const nameOf = (id: string, version: string) => `${id} ${version}`

/** The apps the Hub can install. It comes with the Hub, so it is as trusted as the Hub itself. */
export class Catalog {
  readonly manifests: readonly Manifest[]
  readonly #releases: ReadonlyMap<string, Release>

  private constructor(manifests: readonly Manifest[], releases: ReadonlyMap<string, Release>) {
    this.manifests = manifests
    this.#releases = releases
  }

  /** Reads `<folder>/<id>/<version>/`. Throws with everything that is wrong. */
  static async read(folder: string): Promise<Catalog> {
    const manifests: Manifest[] = []
    const releases = new Map<string, Release>()
    const problems: string[] = []
    for (const id of await foldersIn(folder)) {
      for (const version of await foldersIn(path.join(folder, id))) {
        const read = (file: string) => readFile(path.join(folder, id, version, file), 'utf8')
        const release = {
          manifest: await read('coreloom.yaml'),
          compose: await read('compose.yaml'),
        }
        const manifest = parseManifest(release.manifest)
        const at = `${id}/${version}`
        if (!manifest.ok) {
          problems.push(...manifest.problems.map((it) => `${at}/coreloom.yaml: ${it}`))
          continue
        }
        const { value } = manifest
        if (value.id !== id || value.version !== version) {
          problems.push(`${at} holds ${nameOf(value.id, value.version)}`)
        }
        const compose = parseCompose(release.compose, value)
        if (!compose.ok) {
          problems.push(...compose.problems.map((it) => `${at}/compose.yaml: ${it}`))
        }
        manifests.push(value)
        releases.set(nameOf(id, version), release)
      }
    }
    problems.push(...checkCatalog(manifests))
    if (problems.length > 0) throw new Error(`The catalog is wrong:\n${problems.join('\n')}`)
    return new Catalog(manifests, releases)
  }

  /** The newest version of an app that is not a pre-release. */
  latest(id: string): Manifest | undefined {
    return versionsOf(this.manifests, id).find(({ version }) => !semver.prerelease(version))
  }

  /** Every app that can be installed, in its newest version, by name. */
  offered(): Manifest[] {
    const ids = new Set(this.manifests.map(({ id }) => id))
    return [...ids]
      .flatMap((id) => this.latest(id) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  /** A version that people may have installed. The catalog never loses one: see its README. */
  manifest(id: string, version: string): Manifest {
    const found = versionsOf(this.manifests, id).find((manifest) => manifest.version === version)
    if (!found) throw new Error(`${nameOf(id, version)} is not in the catalog`)
    return found
  }

  release({ id, version }: Manifest): Release {
    const release = this.#releases.get(nameOf(id, version))
    if (!release) throw new Error(`${nameOf(id, version)} is not in the catalog`)
    return release
  }
}

async function foldersIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true })
  return entries.filter((entry) => entry.isDirectory()).map(({ name }) => name)
}
