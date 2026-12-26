import { describe, expect, it } from 'vitest'
import { checkCatalog, dependentsOf, type Plan, planInstall, unusedWithout } from '../src/index.ts'
import { app } from './fixtures.ts'

/** The plan as people read it: "install auth 1.0.0". */
const read = (plan: Plan) =>
  plan.ok ? plan.steps.map(({ action, to }) => `${action} ${to.name} ${to.version}`) : plan.conflict

const auth1 = app('auth 1.0.0')
const auth11 = app('auth 1.1.0')
const auth2 = app('auth 2.0.0')
const uml1 = app('uml 1.0.0', { auth: '^1.0.0' })
const uml2 = app('uml 2.0.0', { auth: '^2.0.0' })
const crew1 = app('crew 1.0.0', { auth: '^1.1.0' })
const crew2 = app('crew 2.0.0', { auth: '^2.0.0' })

describe('planInstall', () => {
  it('brings Coreloom Auth, first, with Coreloom UML', () => {
    const plan = planInstall([uml1, auth1, auth11], [], { id: 'coreloom-uml' })
    expect(read(plan)).toEqual(['install auth 1.1.0', 'install uml 1.0.0'])
  })

  it('reuses what is there', () => {
    const plan = planInstall([uml1, auth1, auth11], [auth1], { id: 'coreloom-uml' })
    expect(read(plan)).toEqual(['install uml 1.0.0'])
  })

  it('updates a dependency only when the new app needs it', () => {
    const plan = planInstall([crew1, uml1, auth1, auth11], [auth1, uml1], { id: 'coreloom-crew' })
    expect(read(plan)).toEqual(['update auth 1.1.0', 'install crew 1.0.0'])
  })

  it('takes an older version of the new app rather than disturb the others', () => {
    const catalog = [crew1, crew2, uml1, auth1, auth11, auth2]
    const plan = planInstall(catalog, [auth11, uml1], { id: 'coreloom-crew' })
    expect(read(plan)).toEqual(['install crew 1.0.0'])
  })

  it('moves the apps already there together when it is the only way', () => {
    const catalog = [crew2, uml1, uml2, auth1, auth2]
    const plan = planInstall(catalog, [auth1, uml1], { id: 'coreloom-crew' })
    expect(read(plan)).toEqual(['update auth 2.0.0', 'install crew 2.0.0', 'update uml 2.0.0'])
  })

  it('names the apps that disagree when there is no way', () => {
    const plan = planInstall([crew2, uml1, auth1, auth2], [auth1, uml1], { id: 'coreloom-crew' })
    expect(read(plan)).toEqual({
      id: 'coreloom-auth',
      requirements: [
        { by: 'coreloom-crew', version: '2.0.0', range: '^2.0.0' },
        { by: 'coreloom-uml', version: '1.0.0', range: '^1.0.0' },
      ],
    })
  })

  it('updates to the newest version, or to the one that is asked for', () => {
    const next = app('auth 1.2.0-beta.1')
    const catalog = [auth1, auth11, next]
    expect(read(planInstall(catalog, [auth1], { id: 'coreloom-auth' }))).toEqual([
      'update auth 1.1.0',
    ])
    const asked = { id: 'coreloom-auth', version: '1.2.0-beta.1' }
    expect(read(planInstall(catalog, [auth1], asked))).toEqual(['update auth 1.2.0-beta.1'])
    expect(read(planInstall(catalog, [auth11], { id: 'coreloom-auth' }))).toEqual([])
  })

  it('never goes back to an older version, nor invents one', () => {
    for (const version of ['1.0.0', '9.0.0']) {
      const plan = planInstall([auth1, auth11], [auth11], { id: 'coreloom-auth', version })
      expect(read(plan)).toEqual({ id: 'coreloom-auth', requirements: [] })
    }
  })

  it('keeps an installed version that left the catalog', () => {
    expect(read(planInstall([uml1], [auth1], { id: 'coreloom-uml' }))).toEqual([
      'install uml 1.0.0',
    ])
  })
})

describe('removal', () => {
  const agent = app('agent 1.0.0', { crew: '^1.0.0' })
  const installed = [agent, uml1, crew1, auth11]
  const names = (apps: { name: string }[]) => apps.map(({ name }) => name)

  it('lists every app that would suffer, even indirectly', () => {
    expect(names(dependentsOf(installed, 'coreloom-crew'))).toEqual(['agent'])
    expect(names(dependentsOf(installed, 'coreloom-auth')).sort()).toEqual(['agent', 'crew', 'uml'])
    expect(dependentsOf(installed, 'coreloom-uml')).toEqual([])
  })

  it('proposes what nothing needs any more, unless people chose it', () => {
    const chain = [agent, crew1, auth11]
    const unused = (requested: string[]) =>
      names(unusedWithout(chain, new Set(requested), 'coreloom-agent'))
    expect(unused(['coreloom-agent'])).toEqual(['crew', 'auth'])
    expect(unused(['coreloom-agent', 'coreloom-crew'])).toEqual([])
    expect(names(unusedWithout(installed, new Set(['coreloom-uml']), 'coreloom-agent'))).toEqual([
      'crew',
    ])
  })
})

describe('checkCatalog', () => {
  it('accepts a sound catalog', () => {
    expect(checkCatalog([auth1, auth2, uml1, uml2, crew2])).toEqual([])
  })

  it('refuses a duplicate, a missing dependency and a loop', () => {
    expect(checkCatalog([auth1, auth1, crew1])).toEqual([
      'coreloom-auth 1.0.0 is published twice',
      'coreloom-crew 1.0.0 requires coreloom-auth ^1.1.0, which does not exist',
    ])
    const a = app('a 1.0.0', { b: '*' })
    const b = app('b 1.0.0', { c: '*' })
    const c = app('c 1.0.0', { b: '*' })
    expect(checkCatalog([a, b, c])).toEqual([
      'these apps require each other: coreloom-b → coreloom-c → coreloom-b',
    ])
  })
})
