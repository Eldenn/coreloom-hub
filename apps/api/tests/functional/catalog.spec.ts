import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import app from '@adonisjs/core/services/app'
import { test } from '@japa/runner'
import { Catalog } from '#app/apps/services/catalog'

test.group('Catalog', () => {
  test('the one that comes with the Hub is sound', async () => {
    await Catalog.read(app.makePath('../../catalog'))
  })

  test('names everything that is wrong', async ({ assert, cleanup }) => {
    const folder = await mkdtemp(path.join(tmpdir(), 'catalog-'))
    cleanup(() => rm(folder, { recursive: true }))
    const from = app.makePath('tests/catalog/coreloom-crew/1.0.0')
    await cp(from, path.join(folder, 'coreloom-crew/1.1.0'), { recursive: true })
    const failure = await Catalog.read(folder).catch(String)
    assert.include(failure, 'coreloom-crew/1.1.0 holds coreloom-crew 1.0.0')
    assert.include(failure, 'requires coreloom-auth')
  })
})
