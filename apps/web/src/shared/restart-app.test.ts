import { expect, it } from 'vitest'
import { addressForNextAccount } from './restart-app'

it.each([
  ['/', '', '/'],
  ['/settings', '?section=calendar', '/settings?section=calendar'],
  ['/assets', '', '/assets'],
  ['/assets/bank-1', '', '/assets'],
  ['/reports/category/food', '?from=2026-01-01', '/reports'],
  ['/activity', '?q=salary&category=food', '/activity'],
])('goes from %s%s to %s for the next account', (pathname, search, expected) => {
  expect(addressForNextAccount(pathname, search)).toBe(expected)
})
