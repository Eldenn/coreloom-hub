import semver from 'semver'
import { type Catalog, versionsOf } from './catalog.ts'
import type { Manifest } from './manifest.ts'

export type Step =
  | { action: 'install'; to: Manifest }
  | { action: 'update'; from: Manifest; to: Manifest }

/** Who asks for what, when no version of an app suits everyone. Nobody: that version is unknown. */
export type Conflict = {
  id: string
  requirements: { by: string; version: string; range: string }[]
}

export type Plan =
  /** In the order to follow: an app comes after the ones it requires. */
  { ok: true; steps: Step[] } | { ok: false; conflict: Conflict }

type Chosen = ReadonlyMap<string, Manifest>

function requirementsOn(id: string, chosen: Chosen): Conflict['requirements'] {
  return [...chosen.values()].flatMap(({ id: by, version, requires }) => {
    const range = requires[id]
    return range === undefined ? [] : [{ by, version, range }]
  })
}

/** Apps with the ones they require first. */
export function inOrder(apps: readonly Manifest[]): Manifest[] {
  const ordered = new Set<Manifest>()
  const byId = new Map(apps.map((app) => [app.id, app]))
  const add = (app: Manifest) => {
    if (ordered.has(app)) return
    for (const id of Object.keys(app.requires)) {
      const required = byId.get(id)
      if (required) add(required)
    }
    ordered.add(app)
  }
  for (const app of apps) add(app)
  return [...ordered]
}

/**
 * What to do to have an app, in a given version or else the newest one that suits the apps already
 * there. Those change version only when they must, and never go back to an older one.
 */
export function planInstall(
  catalog: Catalog,
  installed: readonly Manifest[],
  target: { id: string; version?: string },
): Plan {
  const present = new Map(installed.map((app) => [app.id, app]))
  let conflict: Conflict | undefined

  const candidates = (id: string): Manifest[] => {
    const current = present.get(id)
    const newer = versionsOf(catalog, id).filter(
      ({ version }) => !current || semver.gt(version, current.version),
    )
    if (id !== target.id) return current ? [current, ...newer] : newer
    const all = current ? [...newer, current] : newer
    if (target.version !== undefined) return all.filter(({ version }) => version === target.version)
    // A pre-release is only installed when it is asked for by its version.
    return all.filter((app) => app === current || semver.prerelease(app.version) === null)
  }

  const search = (chosen: Chosen): Chosen | undefined => {
    const wanted = [
      target.id,
      ...[...chosen.values()].flatMap(({ requires }) => Object.keys(requires)),
      ...present.keys(),
    ]
    const id = wanted.find((candidate) => !chosen.has(candidate))
    if (id === undefined) return chosen

    const requirements = requirementsOn(id, chosen)
    for (const app of candidates(id)) {
      // An app that must move for another one does not end up on a pre-release by accident.
      const accidental =
        id !== target.id &&
        app !== present.get(id) &&
        requirements.length === 0 &&
        semver.prerelease(app.version) !== null
      const suits =
        !accidental &&
        requirements.every(({ range }) => semver.satisfies(app.version, range)) &&
        Object.entries(app.requires).every(([required, range]) => {
          const other = chosen.get(required)
          return !other || semver.satisfies(other.version, range)
        })
      if (!suits) continue
      const solution = search(new Map(chosen).set(id, app))
      if (solution) return solution
    }
    // The first dead end is the one met with the newest versions: the easiest to understand.
    conflict ??= explain(id, chosen, requirements)
    return undefined
  }

  /** The app that blocks is either too constrained, or asks others what they cannot give. */
  const explain = (
    id: string,
    chosen: Chosen,
    requirements: Conflict['requirements'],
  ): Conflict => {
    const [best] = candidates(id).filter(({ version }) =>
      requirements.every(({ range }) => semver.satisfies(version, range)),
    )
    if (!best) return { id, requirements }
    const refused = Object.entries(best.requires).find(([required, range]) => {
      const other = chosen.get(required)
      return other && !semver.satisfies(other.version, range)
    })
    if (!refused) return { id, requirements }
    return {
      id: refused[0],
      requirements: requirementsOn(refused[0], new Map(chosen).set(id, best)),
    }
  }

  const solution = search(new Map())
  if (!solution) return { ok: false, conflict: conflict ?? { id: target.id, requirements: [] } }

  const steps = inOrder([...solution.values()]).flatMap((to): Step[] => {
    const from = present.get(to.id)
    if (!from) return [{ action: 'install', to }]
    return from.version === to.version ? [] : [{ action: 'update', from, to }]
  })
  return { ok: true, steps }
}

/** Every app that would stop working without this one, directly or not. */
export function dependentsOf(installed: readonly Manifest[], id: string): Manifest[] {
  const lost = new Set([id])
  // In order, an app always comes after the ones it requires: one pass is enough.
  return inOrder(installed).filter((app) => {
    if (!Object.keys(app.requires).some((required) => lost.has(required))) return false
    lost.add(app.id)
    return true
  })
}

/**
 * The apps that nothing needs any more once one is removed. `requested` holds the ids people chose
 * themselves: those are never proposed.
 */
export function unusedWithout(
  installed: readonly Manifest[],
  requested: ReadonlySet<string>,
  removed: string,
): Manifest[] {
  let kept = installed.filter(({ id }) => id !== removed)
  const unused: Manifest[] = []
  // Backwards, an app always comes before the ones it requires.
  for (const app of inOrder(kept).reverse()) {
    if (requested.has(app.id) || kept.some(({ requires }) => app.id in requires)) continue
    kept = kept.filter((other) => other !== app)
    unused.push(app)
  }
  return unused
}
