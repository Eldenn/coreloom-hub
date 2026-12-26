import { describe, expect, it } from 'vitest'
import { parseManifest } from '../src/index.ts'
import { MANIFEST } from './fixtures.ts'

const problemsOf = (source: string) => {
  const result = parseManifest(source)
  return result.ok ? [] : result.problems
}

describe('parseManifest', () => {
  it('reads sizes in bytes and fills what was left out', () => {
    const result = parseManifest(MANIFEST.replace(/^features:\n.*\n/m, ''))
    expect(result).toMatchObject({
      ok: true,
      value: { resources: { memory: 512 * 1024 ** 2, disk: 2 * 1024 ** 3 }, features: [] },
    })
  })

  it('reports every problem at once, where it is', () => {
    const broken = MANIFEST.replace('1.2.0', 'v1.2')
      .replace('^1.0.0', 'newest')
      .replace('health: /health', 'health: health\nprivileged: true')
    expect(problemsOf(broken)).toEqual([
      'version: expected a version such as 1.2.0',
      'requires.coreloom-auth: expected a range such as ^1.2.0',
      'health: expected a path such as /health',
      'privileged: not allowed',
    ])
  })

  it.each([
    ['another publisher', ['id: coreloom-crew', 'id: crew'], /^id: /],
    ['the Hub itself', ['id: coreloom-crew', 'id: coreloom-hub'], /does not install itself/],
    [
      'itself as a requirement',
      ['id: coreloom-crew', 'id: coreloom-auth'],
      /cannot require itself/,
    ],
    ['sign-in without Coreloom Auth', [/requires:\n.*\n/, ''], /^auth: needs coreloom-auth/],
    ['an unknown derived value', ['from: app.url', 'from: app.token'], /^settings\.1\.from: /],
    ['a setting declared twice', ['key: APP_URL', 'key: DB_PASSWORD'], /declared twice/],
    ['a question without a label', [/label: \{[^}]*\}, /, ''], /^settings\.3\.label: /],
    ['two values for one key', ['schema: 1', 'schema: 1\nschema: 1'], /unique/],
    ['aliases', ['memory: 512MB, disk: 2GB', 'memory: &size 1GB, disk: *size'], /aliases/],
  ] as const)('refuses %s', (_name, [from, to], problem) => {
    const source = MANIFEST.replace(from, to)
    expect(source).not.toBe(MANIFEST)
    expect(problemsOf(source)).toContainEqual(expect.stringMatching(problem))
  })

  it('needs the "auth" section to receive its credentials', () => {
    const source = MANIFEST.replace(/auth:\n.*\n.*\n/, '')
    expect(problemsOf(source)).toEqual(['settings.2.from: needs an "auth" section'])
  })
})
