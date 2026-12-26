import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { COMPOSE, MANIFEST } from './fixtures.ts'

let folder: string
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'manifest-'))
  await writeFile(path.join(folder, 'coreloom.yaml'), MANIFEST)
  await writeFile(path.join(folder, 'compose.yaml'), COMPOSE)
})
afterEach(() => rm(folder, { recursive: true }))

const run = (...args: string[]) =>
  spawnSync(process.execPath, [path.join(import.meta.dirname, '../src/cli.ts'), ...args], {
    encoding: 'utf8',
  })

it('fails the CI of an app with everything there is to fix', async () => {
  expect(run(folder)).toMatchObject({
    status: 0,
    stdout: 'Coreloom Crew 1.2.0 is ready for the Hub.\n',
  })
  await writeFile(path.join(folder, 'compose.yaml'), COMPOSE.replace('[uploads:/data]', '[/:/x]'))
  expect(run(folder)).toMatchObject({
    status: 1,
    stderr: expect.stringMatching(/^compose\.yaml: services\.web\.volumes\.0: /),
  })
  await rm(path.join(folder, 'coreloom.yaml'))
  expect(run(folder)).toMatchObject({ status: 1, stderr: expect.stringContaining('ENOENT') })
  expect(run().status).toBe(2)
})
