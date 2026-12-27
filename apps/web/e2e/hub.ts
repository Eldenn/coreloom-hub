import { execFileSync } from 'node:child_process'
import path from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

/** What `coreloom hub unlock` prints, asked the same way. */
export function newCode(): string {
  const answer = execFileSync(
    'docker',
    ['exec', 'coreloom-hub-hub-1', 'node', 'ace.js', 'hub:unlock'],
    { encoding: 'utf8' },
  )
  const code = /[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(answer)?.[0]
  if (code === undefined) throw new Error(`No code in: ${answer}`)
  return code
}

export async function unlock(page: Page): Promise<void> {
  await page.getByLabel('Code').fill(newCode())
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
}

export async function expectAccessible(page: Page): Promise<void> {
  // Half-way through a fade, colors are not the ones people read.
  await page.evaluate(async () => {
    const ending = document
      .getAnimations()
      .filter(({ effect }) => effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY)
    await Promise.allSettled(ending.map(({ finished }) => finished))
  })
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([])
}

/**
 * Runs the Hub again, as its own update does: with another image, whose catalog is not the same, or
 * without one, as its installer left it.
 */
export function restartHub(image?: string): void {
  const label = '{{index .Config.Labels "com.docker.compose.project.config_files"}}'
  const inspect = ['inspect', '--format', label, 'coreloom-hub-hub-1']
  const file = execFileSync('docker', inspect, { encoding: 'utf8' }).split(',')[0]?.trim() ?? ''
  const files = ['--file', file, ...(image === undefined ? [] : ['--file', '-'])]
  execFileSync(
    'docker',
    [
      ...['compose', '--project-directory', path.dirname(file), ...files],
      ...['up', '--detach', '--wait', '--no-deps', 'hub'],
    ],
    { input: image && JSON.stringify({ services: { hub: { image } } }) },
  )
}
