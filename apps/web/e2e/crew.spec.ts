// The real Coreloom Crew. Its own CI goes through the whole journey, with the published Hub.
import { expect, test } from '@playwright/test'
import { restartHub, unlock } from './hub'

/** The Hub without the newest Crew: scripts/test-install.sh leaves this image. */
const BEFORE = 'coreloom-hub-test:before'

test('installs Coreloom Crew, updates it, then removes it with what it needed', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Once is enough: these pages are not the ones of the Hub.')
  test.setTimeout(600_000)
  restartHub(BEFORE)
  await page.goto('/')
  await unlock(page)
  await page.goto('/catalog')
  await page.getByRole('link', { name: 'Install Coreloom Crew' }).click()
  await expect(page.getByText('Needed by Coreloom Crew')).toBeVisible()
  await page.getByRole('button', { name: 'Install' }).click()
  await expect(page.getByRole('heading', { name: 'Coreloom Crew is installed' })).toBeVisible({
    timeout: 400_000,
  })
  restartHub()
  await page.goto('/')
  await page.getByRole('link', { name: /^Update Coreloom Crew to/ }).click()
  await page.getByRole('button', { name: 'Update', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Coreloom Crew is up to date' })).toBeVisible({
    timeout: 240_000,
  })
  await page.goto('/')
  const url = await page.getByRole('link', { name: 'Open Coreloom Crew' }).getAttribute('href')
  await page.goto(url ?? '')
  await expect(
    page.getByRole('link', { name: 'Continue with your Coreloom account' }),
  ).toBeVisible()

  await page.goto('/apps/coreloom-crew')
  await page.getByRole('button', { name: 'Uninstall' }).click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByLabel('Also uninstall what nothing else needs: Coreloom Auth').check()
  await dialog.getByLabel(/^Also erase the data of Coreloom Crew and Coreloom Auth/).check()
  await dialog.getByLabel('To erase the data, type Coreloom Crew').fill('Coreloom Crew')
  await dialog.getByRole('button', { name: 'Uninstall' }).click()
  await expect(page.getByRole('heading', { name: 'No app installed yet' })).toBeVisible({
    timeout: 120_000,
  })
})
