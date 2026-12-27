// The apps as people get them: the real Coreloom UML, signed in with the real Coreloom Auth.
import { expect, test } from '@playwright/test'
import { unlock } from './hub'

const EMAIL = 'grace@coreloom.test'
const PASSWORD = 'correct-Horse-battery-9'

test('installs Coreloom UML, and signs in to it with the account of the Hub', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Once is enough: these pages are not the ones of the Hub.')
  test.setTimeout(900_000)
  await page.goto('/')
  await unlock(page)
  await page.goto('/catalog')
  await page.getByRole('link', { name: 'Install Coreloom UML' }).click()
  await expect(page.getByText('Needed by Coreloom UML')).toBeVisible()
  // The key it can do without stays empty.
  await page.getByRole('button', { name: 'Install' }).click()
  await expect(page.getByRole('heading', { name: 'Coreloom UML is installed' })).toBeVisible({
    timeout: 600_000,
  })

  await page.getByRole('link', { name: 'My apps' }).click()
  await page.getByRole('link', { name: 'Create my account' }).click()
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Create my account' }).click()
  await expect(page.getByText('It is saved.')).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('link', { name: 'Continue with your Coreloom account' }).click()
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'My apps' })).toBeVisible()

  // Already known there: nothing more is asked.
  const url =
    (await page.getByRole('link', { name: 'Open Coreloom UML' }).getAttribute('href')) ?? ''
  const openUml = async () => {
    await page.goto(`${url}/projects?new=true`)
    await page.getByRole('link', { name: /Coreloom account/ }).click()
    await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible()
  }
  await openUml()
  await page.getByRole('dialog').getByLabel('Name').fill('Billing')
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
  await expect(page.getByRole('heading', { name: 'Billing' }).first()).toBeVisible()

  // What people did is still there after a restart.
  await page.goto('/apps/coreloom-uml')
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByText('Stopped')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByText('Running')).toBeVisible({ timeout: 180_000 })
  await page.goto(`${url}/projects`)
  await expect(page.getByText('Billing').first()).toBeVisible()

  // Signing out of the Hub signs out of UML too.
  await page.goto('/')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Open the Hub' })).toBeVisible()
  await expect(async () => {
    await page.goto(`${url}/projects`)
    await expect(page.getByRole('link', { name: /Coreloom account/ })).toBeVisible({
      timeout: 2000,
    })
  }).toPass({ timeout: 20_000 })

  await page.goto('/')
  await unlock(page)
  await page.goto('/apps/coreloom-uml')
  await page.getByRole('button', { name: 'Uninstall' }).click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByLabel('Also uninstall what nothing else needs: Coreloom Auth').check()
  await dialog.getByLabel(/^Also erase the data of Coreloom UML and Coreloom Auth/).check()
  await dialog.getByLabel('To erase the data, type Coreloom UML').fill('Coreloom UML')
  await dialog.getByRole('button', { name: 'Uninstall' }).click()
  await expect(page.getByRole('heading', { name: 'No app installed yet' })).toBeVisible({
    timeout: 120_000,
  })
})
