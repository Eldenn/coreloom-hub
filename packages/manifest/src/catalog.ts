import semver from 'semver'
import type { Manifest } from './manifest.ts'

/** Every published version of every app, checked together. */
export type Catalog = readonly Manifest[]

export function versionsOf(catalog: Catalog, id: string): Manifest[] {
  return catalog
    .filter((manifest) => manifest.id === id)
    .sort((a, b) => semver.rcompare(a.version, b.version))
}

/** A loop between apps, whatever their versions: none of them could start first. */
function findLoop(catalog: Catalog): string[] | undefined {
  const cleared = new Set<string>()
  const visit = (id: string, trail: string[]): string[] | undefined => {
    if (trail.includes(id)) return [...trail.slice(trail.indexOf(id)), id]
    if (cleared.has(id)) return undefined
    for (const { requires } of versionsOf(catalog, id)) {
      for (const required of Object.keys(requires)) {
        const loop = visit(required, [...trail, id])
        if (loop) return loop
      }
    }
    cleared.add(id)
    return undefined
  }
  for (const { id } of catalog) {
    const loop = visit(id, [])
    if (loop) return loop
  }
  return undefined
}

/** What must stop the publication of a catalog. Empty when it is sound. */
export function checkCatalog(catalog: Catalog): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const { id, version, requires } of catalog) {
    const release = `${id} ${version}`
    if (seen.has(release)) problems.push(`${release} is published twice`)
    seen.add(release)
    for (const [required, range] of Object.entries(requires)) {
      const found = versionsOf(catalog, required).some((candidate) =>
        semver.satisfies(candidate.version, range),
      )
      if (!found) problems.push(`${release} requires ${required} ${range}, which does not exist`)
    }
  }
  const loop = findLoop(catalog)
  if (loop) problems.push(`these apps require each other: ${loop.join(' → ')}`)
  return problems
}
