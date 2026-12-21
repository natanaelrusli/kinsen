import { describe, expect, it } from 'vitest'
import { spendFromReserve } from './reserve-expense.js'
import type { BudgetPeriod } from './model.js'

const period: BudgetPeriod = { id: 'p', totalAmount: 10_000_000, reserveAmount: 2_000_000, flexibleAllocation: 5_000_000, plannedAllocation: 3_000_000, startDate: '2026-12-01', endDate: '2026-12-31' }

describe('spendFromReserve', () => {
  it('lowers Cold money and the total together and logs it', () => {
    const next = spendFromReserve(period, { id: 'c1', date: '2026-12-20', amount: 500_000, description: ' Laptop repair ' })
    expect(next).toMatchObject({ totalAmount: 9_500_000, reserveAmount: 1_500_000, flexibleAllocation: 5_000_000, plannedAllocation: 3_000_000 })
    expect(next.totalAmount).toBe(next.reserveAmount + next.flexibleAllocation + next.plannedAllocation)
    expect(next.reserveLog).toEqual([{ id: 'c1', date: '2026-12-20', change: -500_000, reserveAfter: 1_500_000, reason: 'EXPENSE', note: 'Laptop repair' }])
  })
  it('rejects more than the Cold money holds, and bad input', () => {
    expect(() => spendFromReserve(period, { id: 'c', date: '2026-12-20', amount: 2_000_001, description: 'x' })).toThrow('Not enough Cold money')
    expect(() => spendFromReserve(period, { id: 'c', date: '2026-12-20', amount: 0, description: 'x' })).toThrow()
    expect(() => spendFromReserve(period, { id: 'c', date: '2026-12-20', amount: 1, description: ' ' })).toThrow()
  })
})
