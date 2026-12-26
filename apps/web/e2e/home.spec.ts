import { expect, test } from '@playwright/test'
import { expectAccessible, newCode, unlock } from './hub'

test('opens with a code from the terminal, in both languages', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Open the Hub' })).toBeVisible()
  await expectAccessible(page)

  await page.getByLabel('Code').fill('AAAA-AAAA')
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByRole('alert')).toContainText('This code is wrong')
  await expectAccessible(page)

  const problems: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await page.getByLabel('Code').fill(newCode())
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByRole('heading', { name: 'No app installed yet' })).toBeVisible()
  await expect(page.getByText(/^Version /)).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: 'Français' }).click()
  await expect(page.getByRole('heading', { name: 'Aucune application installée' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  expect(problems).toEqual([])

  await page.getByRole('button', { name: 'Verrouiller le Hub' }).click()
  await expect(page.getByRole('heading', { name: 'Ouvrir le Hub' })).toBeVisible()
})

test('says when the Hub does not answer, and recovers', async ({ page }) => {
  await page.route('**/api/apps', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'The Hub does not answer' })).toBeVisible()
  await expectAccessible(page)
  await page.unroute('**/api/apps')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Open the Hub' })).toBeVisible()
})

test('leads back from an unknown address', async ({ page }) => {
  await page.goto('/nowhere')
  await unlock(page)
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('link', { name: 'Back to the home page' }).click()
  await expect(page.getByRole('heading', { name: 'No app installed yet' })).toBeVisible()
})
