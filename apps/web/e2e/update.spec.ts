// The whole way of an update, on the real engine: scripts/test-install.sh leaves the image of a Hub
// whose catalog has a newer version of the test app.
import { execFileSync } from 'node:child_process'
import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, unlock } from './hub'

const HUB = 'coreloom-hub-hub-1'
const NEXT = 'services: { hub: { image: "coreloom-hub-test:next" } }'
const docker = (args: string[], input?: string) =>
  execFileSync('docker', args, { input, encoding: 'utf8' }).trim()

/** Runs the Hub again, as its own update does. `extra` changes what its installer wrote. */
function restartHub(extra?: string): void {
  const file = docker([
    ...[
      'inspect',
      '--format',
      '{{index .Config.Labels "com.docker.compose.project.config_files"}}',
    ],
    HUB,
  ]).split(',')[0]
  docker(
    [
      ...[
        'compose',
        '--project-directory',
        (file ?? '').replace(/\/[^/]*$/, ''),
        '--file',
        file ?? '',
      ],
      ...(extra === undefined ? [] : ['--file', '-']),
      ...['up', '--detach', '--wait', '--no-deps', 'hub'],
    ],
    extra,
  )
}

async function uninstall(page: Page): Promise<void> {
  await page.goto('/apps/coreloom-notes')
  await page.getByRole('button', { name: 'Uninstall' }).click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByLabel('Also uninstall what nothing else needs: Coreloom Auth').check()
  await dialog.getByLabel('Also erase the data of notes and Coreloom Auth, for good').check()
  await dialog.getByLabel('To erase the data, type notes').fill('notes')
  await dialog.getByRole('button', { name: 'Uninstall' }).click()
  await expect(page.getByRole('heading', { name: 'No app installed yet' })).toBeVisible({
    timeout: 60_000,
  })
}

test('updates an app, and keeps its data and its settings', async ({ page }) => {
  test.setTimeout(480_000)
  await page.goto('/')
  await unlock(page)
  await page.goto('/install/coreloom-notes')
  await page.getByLabel('Greeting').fill('Hello')
  await page.getByRole('button', { name: 'Install' }).click()
  await expect(page.getByRole('heading', { name: 'notes is installed' })).toBeVisible({
    timeout: 240_000,
  })

  restartHub(NEXT)
  try {
    await page.goto('/')
    await expect(page.getByRole('link', { name: 'Update notes to 1.1.0' })).toBeVisible()
    await expectAccessible(page)
    await page.goto('/apps/coreloom-notes')
    await expect(page.getByRole('heading', { name: 'notes' })).toBeVisible()
    await expectAccessible(page)
    await page.getByRole('link', { name: 'Update to 1.1.0' }).click()
    await expect(page.getByRole('heading', { name: 'Update notes' })).toBeVisible()
    await expect(page.getByText('1.0.0 → 1.1.0')).toBeVisible()
    // It was answered when the app was installed.
    await expect(page.getByLabel('Greeting')).toHaveCount(0)
    await expectAccessible(page)
    await page.getByRole('button', { name: 'Update', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'notes is up to date' })).toBeVisible({
      timeout: 120_000,
    })
    await expectAccessible(page)

    const marks = docker(['exec', 'coreloom-notes-web-1', 'cat', '/data/setups'])
    expect(marks).toBe('1.0.0 1.1.0')
    await page.goto('/')
    await expect(page.getByText('Version 1.1.0')).toBeVisible()
    const url = await page.getByRole('link', { name: 'Open notes' }).getAttribute('href')
    await page.goto(`${url}/me`)
    await expect(page.locator('body')).toContainText('"greeting":"Hello"')
    await uninstall(page)
  } finally {
    restartHub()
  }
})

test('offers to put back an update that nothing could undo', async ({ page }) => {
  await page.goto('/')
  await unlock(page)
  const notes = {
    ...{ id: 'coreloom-notes', name: 'notes', version: '1.1.0', requires: [] },
    description: { en: 'Notes', fr: 'Notes' },
    resources: { memory: 1, disk: 1 },
  }
  const installed = {
    ...{ version: '1.0.0', running: false, update: '1.1.0' },
    ...{ url: 'http://notes.coreloom.localhost', requiredBy: [], unusedWithout: [] },
  }
  let unfinished = true
  await page.route('**/api/apps', (route) =>
    route.fulfill({ json: [{ ...notes, installed: { ...installed, unfinished } }] }),
  )
  await page.route('**/api/recovery', (route) => {
    unfinished = false
    return route.fulfill({ status: 204 })
  })
  await page.reload()
  await expect(page.getByText('Interrupted update: notes')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Update notes to 1.1.0' })).toHaveCount(0)
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Put the previous version back' }).click()
  await expect(page.getByRole('link', { name: 'Update notes to 1.1.0' })).toBeVisible()
  await expect(page.getByText('Interrupted update: notes')).toHaveCount(0)
})
