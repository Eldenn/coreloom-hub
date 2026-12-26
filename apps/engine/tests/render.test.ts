import { expect, test } from 'vitest'
import { renderCompose } from '../src/render.ts'

const image = `web@sha256:${'a'.repeat(64)}`
const render = (services: Parameters<typeof renderCompose>[1]['services'], settings = {}) =>
  JSON.parse(renderCompose('coreloom-crew', { services, volumes: { data: {} } }, settings))

test('fills in the settings, whatever they hold', () => {
  const { services } = render(
    { web: { image, environment: { URL: 'db://${KEY}@db', RAW: '$${KEY} $$HOME' } } },
    { KEY: 'a$b"${KEY}' },
  )
  // Compose turns each double dollar into one, and expands nothing.
  expect(services.web.environment).toEqual({
    URL: 'db://a$$b"$${KEY}@db',
    RAW: '$${KEY} $$HOME',
  })
})

test('fails on a setting it was not given', () => {
  expect(() => render({ web: { image, environment: { URL: '${KEY}' } } })).toThrow(
    'The setting KEY has no value',
  )
})

test('restarts every service, except those that do their work once', () => {
  const { services } = render({
    web: {
      image,
      depends_on: {
        migrate: { condition: 'service_completed_successfully' },
        database: { condition: 'service_healthy' },
      },
    },
    migrate: { image },
    database: { image },
  })
  expect(services.web.restart).toBe('unless-stopped')
  expect(services.database.restart).toBe('unless-stopped')
  expect(services.migrate.restart).toBe('no')
  expect(services.web.security_opt).toEqual(['no-new-privileges:true'])
  expect(services.web.labels).toEqual({ 'coreloom.app': 'coreloom-crew' })
})
