import { describe, expect, it } from 'vitest'
import { createSampleSnapshot, type DateOnly, type Transaction } from '@kinsen/budget-domain'
import { buildStatisticsView } from './statistics-model'

const today: DateOnly = '2026-03-10'
let id = 0
const spend = (date: DateOnly, amount: number, extra: Partial<Transaction> = {}): Transaction => ({ id: `t${id++}`, date, amount, categoryId: 'food', description: 'Lunch', ...extra })
const view = (transactions: Transaction[], months = 6) => buildStatisticsView({ ...createSampleSnapshot(today), transactions }, today, months)

describe('buildStatisticsView', () => {
  it('returns null without spending in the range, ignoring future expenses', () => {
    expect(view([])).toBeNull()
    expect(view([spend('2026-03-11', 1_000)])).toBeNull()
    expect(view([spend('2025-01-01', 1_000)], 3)).toBeNull()
  })

  it('fills empty months and separates commitments', () => {
    const result = view([spend('2026-01-01', 100), spend('2026-03-01', 50), spend('2026-03-02', 900, { plannedExpenseId: 'rent' })])!
    expect(result.months).toEqual([
      { month: '2026-01-01', everyday: 100, commitment: 0, total: 100 },
      { month: '2026-02-01', everyday: 0, commitment: 0, total: 0 },
      { month: '2026-03-01', everyday: 50, commitment: 900, total: 950 },
    ])
  })

  it('compares this month with the same days of completed months', () => {
    const result = view([spend('2026-01-01', 100), spend('2026-01-20', 1_000), spend('2026-02-10', 300), spend('2026-03-09', 500)])!
    expect(result).toMatchObject({ completedMonths: 2, monthlyAverage: 700, thisMonth: 500, usualByNow: 200 })
    expect(result.categories).toMatchObject([{ id: 'food', monthlyAverage: 700, thisMonth: 500, usualByNow: 200 }])
  })

  it('leaves a month that tracking began partway through out of the averages', () => {
    const result = view([spend('2026-01-20', 100), spend('2026-02-05', 300), spend('2026-03-09', 500)])!
    expect(result).toMatchObject({ completedMonths: 1, monthlyAverage: 300, usualByNow: 300 })
    expect(result.months).toHaveLength(3)
  })

  it('has no averages when only the current month has data', () => {
    expect(view([spend('2026-03-09', 500)])).toMatchObject({ completedMonths: 0, monthlyAverage: 0, usualByNow: 0, days: 2, noSpendDays: 1 })
  })

  it('counts days from the window start when tracking began earlier', () => {
    expect(view([spend('2025-01-01', 1), spend('2026-03-10', 1)], 3)).toMatchObject({ from: '2026-01-01', days: 69, noSpendDays: 68 })
  })

  it('averages weekdays over every elapsed one, Monday first', () => {
    // Mon 2 March to Tue 10 March: two Mondays, two Tuesdays, one of each other day.
    const result = view([spend('2026-03-02', 100), spend('2026-03-10', 60), spend('2026-03-08', 70)])!
    expect(result.weekdays.map((row) => row.average)).toEqual([50, 30, 0, 0, 0, 0, 70])
  })

  it('groups repeated descriptions and takes the median everyday expense', () => {
    const result = view([spend('2026-03-01', 10), spend('2026-03-02', 30, { description: ' lunch ' }), spend('2026-03-03', 500, { description: 'Shoes' }), spend('2026-03-03', 9_000, { plannedExpenseId: 'rent' })])!
    expect(result.frequent).toEqual([{ description: 'Lunch', count: 2, total: 40 }])
    expect(result.typicalExpense).toBe(30)
  })

  it('keeps spending from removed categories', () => {
    expect(view([spend('2026-03-01', 10, { categoryId: 'gone' })])!.categories).toMatchObject([{ id: 'uncategorized', thisMonth: 10 }])
  })
})
