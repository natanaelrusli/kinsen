import { describe, expect, it } from 'vitest'
import { spendingAverages } from './averages.js'
import type { BudgetSnapshot } from './model.js'

const snapshot = (transactions: BudgetSnapshot['transactions']): BudgetSnapshot => ({
  period: { id: 'p', totalAmount: 1, reserveAmount: 0, flexibleAllocation: 1, plannedAllocation: 0, startDate: '2026-11-02', endDate: '2026-11-30' },
  categories: [], plannedExpenses: [], transactions,
})
const tx = (date: string, amount: number) => ({ id: date + amount, description: 'x', categoryId: 'c', amount, date })

describe('spendingAverages', () => {
  it('splits weekdays and weekends and counts empty days as zero', () => {
    // 2026-11-02 is a Monday; through Sunday 11-08 there are 5 weekdays and 2 weekend days.
    const result = spendingAverages(snapshot([tx('2026-11-02', 50000), tx('2026-11-04', 50000), tx('2026-11-07', 40000), tx('2026-11-08', 20000)]), '2026-11-08')
    expect(result.weekday).toEqual({ days: 5, spent: 100000, average: 20000, commitmentSpent: 0, everydayAverage: 20000 })
    expect(result.weekend).toEqual({ days: 2, spent: 60000, average: 30000, commitmentSpent: 0, everydayAverage: 30000 })
    expect(result.overall.average).toBe(Math.round(160000 / 7))
  })
  it('returns zeros before the period starts', () => {
    expect(spendingAverages(snapshot([]), '2026-11-01').overall).toEqual({ days: 0, spent: 0, average: 0, commitmentSpent: 0, everydayAverage: 0 })
  })
  it('shows the everyday average with commitment payments left out', () => {
    const rent = { ...tx('2026-11-03', 700000), plannedExpenseId: 'rent', plannedOccurrenceDate: '2026-11-03' }
    const result = spendingAverages(snapshot([tx('2026-11-02', 50000), rent, tx('2026-11-08', 20000)]), '2026-11-08')
    expect(result.weekday).toMatchObject({ spent: 750000, average: 150000, commitmentSpent: 700000, everydayAverage: 10000 })
    expect(result.weekend).toMatchObject({ spent: 20000, commitmentSpent: 0, everydayAverage: 10000 })
    expect(result.overall).toMatchObject({ commitmentSpent: 700000, everydayAverage: Math.round(70000 / 7) })
  })
})
