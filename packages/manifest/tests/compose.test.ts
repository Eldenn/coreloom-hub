import { describe, expect, it } from 'vitest'
import { parseCompose, parseManifest } from '../src/index.ts'
import { COMPOSE, DIGEST, MANIFEST } from './fixtures.ts'

const manifest = parseManifest(MANIFEST)
if (!manifest.ok) throw new Error(manifest.problems.join('\n'))

const problemsOf = (source: string) => {
  const result = parseCompose(source, manifest.value)
  return result.ok ? [] : result.problems
}
/** Adds lines to the web service. */
const web = (lines: string) => COMPOSE.replace('  web:\n', `  web:\n    ${lines}\n`)

describe('parseCompose', () => {
  it('accepts an app that stays in its place', () => {
    expect(problemsOf(COMPOSE)).toEqual([])
  })

  it.each([
    ['a privileged container', web('privileged: true'), 'services.web.privileged: not allowed'],
    [
      'the network of the machine',
      web('network_mode: host'),
      'services.web.network_mode: not allowed',
    ],
    ['its processes', web('pid: host'), 'services.web.pid: not allowed'],
    ['more rights', web('cap_add: [SYS_ADMIN]'), 'services.web.cap_add: not allowed'],
    ['a device', web('devices: [/dev/sda]'), 'services.web.devices: not allowed'],
    ['a port of the machine', web('ports: ["80:80"]'), 'services.web.ports: not allowed'],
    ['a build', web('build: .'), 'services.web.build: not allowed'],
    ['a file of the machine', web('env_file: /etc/passwd'), 'services.web.env_file: not allowed'],
    [
      'another file',
      web('extends: { file: /x.yaml, service: x }'),
      'services.web.extends: not allowed',
    ],
    ['another project', `${COMPOSE}include: [/x.yaml]\n`, 'include: not allowed'],
    ['another name', `${COMPOSE}name: coreloom-auth\n`, 'name: not allowed'],
    [
      'another network',
      `${COMPOSE}networks: { default: { external: true } }\n`,
      'networks: not allowed',
    ],
    ['merged keys', web('<<: { privileged: true }'), 'services.web.<<: not allowed'],
    [
      'a weaker isolation',
      web('security_opt: ["seccomp:unconfined"]'),
      expect.stringMatching(/^services\.web\.security_opt\.0: /),
    ],
    [
      'a volume that hides a folder',
      COMPOSE.replace(
        'database: {}',
        'database: { driver_opts: { type: none, o: bind, device: / } }',
      ),
      'volumes.database.driver_opts: not allowed',
    ],
    [
      'the volume of another app',
      COMPOSE.replace('database: {}', 'database: { external: true }'),
      'volumes.database.external: not allowed',
    ],
  ])('refuses %s', (_name, source, problem) => {
    expect(source).not.toBe(COMPOSE)
    expect(problemsOf(source)).toContainEqual(problem)
  })

  it.each([
    '/:/host',
    './data:/data',
    '~/data:/data',
    '/var/run/docker.sock:/var/run/docker.sock',
    '${APP_URL}:/data',
    'uploads:/data:rw,shared',
    '{ type: bind, source: /, target: /host }',
  ])('refuses the mount %s', (mount) => {
    const source = COMPOSE.replace('[uploads:/data]', JSON.stringify([mount]))
    expect(problemsOf(source)).toContainEqual(
      'services.web.volumes.0: only volumes of the app are allowed, as name:/folder',
    )
  })

  it.each([
    'postgres:17',
    'postgres:latest',
    '${API_KEY}',
    `\${API_KEY}@${DIGEST}`,
    'postgres@sha256:abc',
  ])('refuses the image %s, which can change', (image) => {
    const source = COMPOSE.replace(`postgres@${DIGEST}`, image)
    expect(problemsOf(source)).toContainEqual(expect.stringMatching(/^services\.postgres\.image: /))
  })

  it.each([
    '$HOME',
    '${HOME:-/root}',
    '${API_KEY:?}',
    '$${API_KEY} $HOME',
  ])('refuses the variable in %j', (value) => {
    const source = web(`command: ${JSON.stringify(value)}`)
    expect(problemsOf(source)).toHaveLength(1)
  })

  it('finds what does not match the manifest', () => {
    const source = COMPOSE.replace('      API_KEY: ${API_KEY}\n', '      OTHER: ${OTHER}\n')
      .replace('profiles: [search]', 'profiles: [vectors]')
      .replace('[uploads:/data]', '[files:/data]')
      .replaceAll('postgres:', 'db:')
      .replace('  uploads:\n', '')
    expect(problemsOf(source)).toEqual([
      'backup.databases: compose.yaml has no service "postgres"',
      'backup.volumes: compose.yaml has no volume "uploads"',
      'services.web.volumes: "files" is missing from "volumes"',
      'services.search.profiles: no feature is called "vectors"',
      'features: no service has the profile "search"',
      '${OTHER} is not a setting of the manifest',
      'settings: compose.yaml never uses API_KEY',
    ])
  })

  it('needs the web service, always there', () => {
    expect(problemsOf(web('profiles: [search]'))).toEqual([
      'web.service: the web service cannot be optional',
    ])
    expect(problemsOf(COMPOSE.replace('  web:', '  site:'))).toEqual([
      'web.service: compose.yaml has no service "web"',
    ])
  })
})
