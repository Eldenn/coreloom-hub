// Needs the two test apps in the catalog: scripts/test-install.sh puts them there.
import { expect, test } from '@playwright/test'
import { expectAccessible, unlock } from './hub'

test('installs an app with the one it needs, then removes both', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/')
  await unlock(page)
  await page.getByRole('link', { name: 'See the catalog' }).click()
  await expect(page.getByRole('heading', { name: 'Catalog', exact: true })).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('link', { name: 'Install notes' }).click()
  await expect(page.getByText('Needed by notes')).toBeVisible()
  await expectAccessible(page)
  await page.getByLabel('Greeting').fill('Hello $HOME')
  await page.getByRole('button', { name: 'Install' }).click()

  await expect(page.getByRole('heading', { name: 'Installing notes' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Installing…' })).toBeVisible()
  await expectAccessible(page)
  // The page can be left, or lost: the installation goes on.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'notes is installed' })).toBeVisible({
    timeout: 120_000,
  })
  await expectAccessible(page)

  await page.getByRole('link', { name: 'My apps' }).click()
  await expect(page.getByText('Running')).toHaveCount(2)
  await expectAccessible(page)

  // The two apps work, and sign in from one to the other.
  const url = await page.getByRole('link', { name: 'Open notes' }).getAttribute('href')
  await page.goto(`${url}/auth/login`)
  await expect(page.locator('body')).toContainText('"person":"ada","greeting":"Hello $HOME"')
  await page.goto('/')

  await page.getByRole('link', { name: 'Manage auth' }).click()
  await expect(page.getByText('Uninstall these apps first, they need it: notes.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Uninstall' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('will stop working well: notes')
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Cancel' }).click()

  await page.goto('/apps/coreloom-notes')
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByText('Stopped')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByText('Running')).toBeVisible({ timeout: 30_000 })

  await page.getByRole('button', { name: 'Uninstall' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByLabel('Also erase the data of notes, for good')).toBeVisible()
  await dialog.getByLabel('Also uninstall what nothing else needs: auth').check()
  await dialog.getByLabel('Also erase the data of notes and auth, for good').check()
  await expect(dialog.getByRole('button', { name: 'Uninstall' })).toBeDisabled()
  await dialog.getByLabel('To erase the data, type notes').fill('notes')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Uninstall' }).click()
  await expect(page.getByRole('heading', { name: 'No app installed yet' })).toBeVisible({
    timeout: 60_000,
  })
})

test('explains a failure', async ({ page }) => {
  await page.route('**/api/installation', (route) =>
    route.fulfill({
      json: {
        installation: {
          app: { id: 'coreloom-notes', name: 'notes', url: 'http://notes.coreloom.localhost' },
          status: 'failed',
          error: 'docker compose up failed (1):\ncontainer coreloom-notes-web-1 exited (1)',
          apps: [
            {
              ...{ id: 'coreloom-auth', name: 'auth', version: '1.0.0' },
              ...{ status: 'removed', stage: 'check' },
            },
            {
              ...{ id: 'coreloom-notes', name: 'notes', version: '1.0.0' },
              ...{ status: 'failed', stage: 'start' },
            },
          ],
          log: [{ id: 1, app: 'notes', line: 'web-1  | Error: no such host' }],
        },
      },
    }),
  )
  await page.goto('/installation')
  await unlock(page)
  await expect(page.getByRole('heading', { name: 'notes could not be installed' })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('exited (1)')
  await expectAccessible(page)
  await page.getByRole('link', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Install notes' })).toBeVisible()
})
