import { mkdir, rm, writeFile } from 'node:fs/promises'
import app from '@adonisjs/core/services/app'
import { test } from '@japa/runner'

test.group('Server', (group) => {
  // The image puts the web app there: a stand-in is enough to test how it is served.
  group.setup(async () => {
    await mkdir(app.publicPath('assets'), { recursive: true })
    await writeFile(app.publicPath('index.html'), '<title>Web app</title>')
    await writeFile(app.publicPath('assets/app-1a2b.js'), '')
    return () => rm(app.publicPath(), { recursive: true })
  })

  test('says that it is up, and in which version', async ({ client }) => {
    const response = await client.get('/api/health')
    response.assertStatus(200)
    response.assertBody({ status: 'ok', version: 'development' })
  })

  test('leaves every screen to the web app, protected', async ({ client }) => {
    for (const path of ['/', '/apps/coreloom-auth']) {
      const response = await client.get(path)
      response.assertStatus(200)
      response.assertTextIncludes('Web app')
      response.assertHeader('cache-control', 'no-cache')
      response.assertHeader('x-content-type-options', 'nosniff')
      response.assertHeader('referrer-policy', 'no-referrer')
    }
  })

  test('lets browsers keep the files whose name follows their content', async ({ client }) => {
    const response = await client.get('/assets/app-1a2b.js')
    response.assertHeader('cache-control', 'public, max-age=31536000, immutable')
  })

  test('answers an unknown API address with an error, not a page', async ({ client }) => {
    const response = await client.get('/api/unknown').accept('json')
    response.assertStatus(404)
    response.assertBody({ message: 'Not found' })
  })
})
