import { expect, it } from 'vitest'
import { formatSize } from './size'

it('writes sizes the way each language does', () => {
  expect(formatSize(512 * 1024 ** 2, 'en')).toBe('512 MB')
  expect(formatSize(1.5 * 1024 ** 3, 'fr')).toMatch(/^1,5\sGo$/)
})
