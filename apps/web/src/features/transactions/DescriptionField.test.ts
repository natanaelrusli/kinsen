import type { DateOnly, Transaction } from '@kinsen/budget-domain'
import { expect, it } from 'vitest'
import { suggestDescriptions } from './DescriptionField'

const spent = (description: string, date: string): Transaction => ({ id: `${description}-${date}`, description, date: date as DateOnly, categoryId: 'food', amount: 1 })
const history = [spent('Kopi susu', '2026-10-01'), spent('KOPI SUSU', '2026-10-05'), spent('Es kopi', '2026-10-09'), spent('Kopi', '2026-10-02')]

it('ranks prefix matches first, then recent ones, and merges case-only duplicates', () => {
  expect(suggestDescriptions(history, 'kop')).toEqual(['KOPI SUSU', 'Kopi', 'Es kopi'])
})

it('offers nothing for an empty query or the exact text already typed', () => {
  expect(suggestDescriptions(history, '  ')).toEqual([])
  expect(suggestDescriptions(history, 'es kopi')).toEqual([])
})
