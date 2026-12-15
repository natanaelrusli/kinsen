import { describe, expect, it } from 'vitest'
import { nextWindow, previousWindow, recommendBudget, shouldProposeBudget } from './budget-recommendation.js'
import type { BudgetSnapshot, Category, DateOnly, Transaction } from './model.js'

const d = (s: string) => s as DateOnly
const flex = (id: string, allocation: number): Category => ({ id, name: id, mode: 'DAILY', bucket: 'FLEXIBLE', allocation, color: '#112233' })
const bills: Category = { id: 'bills', name: 'Bills', mode: 'SCHEDULED', bucket: 'PLANNED', allocation: 1_000_000, color: '#445566' }
let n = 0
const tx = (categoryId: string, date: string, amount: number): Transaction => ({ id: `t${n++}`, description: 'x', categoryId, amount, date: d(date) })
const spend = (categoryId: string, date: string, total: number, count = 1) => Array.from({ length: count }, () => tx(categoryId, date, total / count))

function snap(over: Partial<BudgetSnapshot> = {}, categories: Category[] = [flex('food', 1_000_000), flex('fun', 500_000), bills]): BudgetSnapshot {
  const flexibleAllocation = categories.filter(c => c.bucket === 'FLEXIBLE').reduce((s, c) => s + c.allocation, 0)
  const plannedAllocation = categories.filter(c => c.bucket === 'PLANNED').reduce((s, c) => s + c.allocation, 0)
  return {
    period: { id: 'p', totalAmount: 3_000_000, reserveAmount: 500_000, flexibleAllocation, plannedAllocation, startDate: d('2026-11-01'), endDate: d('2026-11-30') },
    categories, plannedExpenses: [], transactions: [], subscriptions: [], ...over,
  }
}
const item = (s: BudgetSnapshot, today: string, id: string, opts = {}) => recommendBudget(s, d(today), opts)!.items.find(i => i.categoryId === id)!

describe('windows', () => {
  it('moves by calendar month for a full month, else by length', () => {
    expect(previousWindow({ startDate: d('2026-03-01'), endDate: d('2026-03-31') })).toEqual({ startDate: '2026-02-01', endDate: '2026-02-28' })
    expect(nextWindow({ startDate: d('2026-11-01'), endDate: d('2026-11-30') })).toEqual({ startDate: '2026-12-01', endDate: '2026-12-31' })
    expect(nextWindow({ startDate: d('2026-11-25'), endDate: d('2026-12-24') })).toEqual({ startDate: '2026-12-25', endDate: '2027-01-23' })
  })
})

describe('shouldProposeBudget', () => {
  const period = snap().period!
  it('is true after the period ends and in the first week of a period, never for samples or no period', () => {
    expect(shouldProposeBudget(period, d('2026-12-01'))).toBe(true)
    expect(shouldProposeBudget(period, d('2026-11-05'))).toBe(true)
    expect(shouldProposeBudget(period, d('2026-11-20'))).toBe(false)
    expect(shouldProposeBudget({ ...period, isSample: true }, d('2026-12-01'))).toBe(false)
    expect(shouldProposeBudget(null, d('2026-12-01'))).toBe(false)
  })
})

describe('recommendBudget', () => {
  it('returns null for no period or the sample budget', () => {
    expect(recommendBudget(snap({ period: null }), d('2026-12-01'))).toBeNull()
    const s = snap(); expect(recommendBudget({ ...s, period: { ...s.period!, isSample: true } }, d('2026-12-01'))).toBeNull()
  })

  it('suggests spend plus buffer rounded up for an overspent flexible category, within the cap', () => {
    const s = snap({ transactions: spend('food', '2026-11-03', 1_100_000, 2) })
    const food = item(s, '2026-12-01', 'food')
    expect(food).toMatchObject({ suggested: 1_160_000, reason: 'OVERSPENT', capped: false })
    expect(food.evidence).toMatchObject({ spent: 1_100_000, allocation: 1_000_000 })
  })

  it('limits a big jump to the per-cycle change cap', () => {
    const s = snap({ transactions: spend('food', '2026-11-03', 3_000_000, 6) })
    expect(item(s, '2026-12-01', 'food')).toMatchObject({ suggested: 1_250_000, capped: true, reason: 'OVERSPENT' })
  })

  it('lowers an underused category and leaves close ones alone', () => {
    const s = snap({ transactions: [...spend('food', '2026-11-03', 600_000, 3), ...spend('fun', '2026-11-03', 480_000, 3)] })
    expect(item(s, '2026-12-01', 'food')).toMatchObject({ suggested: 750_000, reason: 'UNDERUSED', capped: true })
    expect(item(s, '2026-12-01', 'fun')).toMatchObject({ suggested: 500_000, reason: 'UNCHANGED' })
  })

  it('keeps a category with no history and does not use its name', () => {
    const s = snap({ transactions: spend('food', '2026-11-03', 1_000_000, 2) })
    expect(item(s, '2026-12-01', 'fun')).toMatchObject({ suggested: 500_000, reason: 'NO_DATA' })
  })

  it('proposes nothing when tracking started after the basis month', () => {
    const s = snap({ transactions: spend('food', '2026-11-25', 100_000) })
    expect(recommendBudget(s, d('2026-12-01'))!.items).toEqual([])
  })

  it('caps one huge payment so it is not repeated', () => {
    const s = snap({ transactions: [...spend('food', '2026-11-03', 500_000, 5), tx('food', '2026-11-04', 5_000_000)] })
    const food = item(s, '2026-12-01', 'food')
    expect(food.outlierAdjusted).toBe(true)
    expect(food.evidence.spent).toBeLessThan(2_000_000)
  })

  it('smooths over earlier cycles when history exists', () => {
    const s = snap({ transactions: [...spend('food', '2026-09-05', 1_500_000, 3), ...spend('food', '2026-10-05', 1_500_000, 3), ...spend('food', '2026-11-05', 1_000_000, 3)] })
    const food = item(s, '2026-12-01', 'food', { maxChange: 1 })
    expect(food.evidence.windows).toBe(3)
    expect(food.suggested).toBeGreaterThan(1_050_000)
    expect(food.suggested).toBeLessThan(1_575_000)
  })

  it('sets a scheduled category to what is due next cycle', () => {
    const s = snap({ plannedExpenses: [{ id: 'rent', name: 'Rent', categoryId: 'bills', amount: 1_200_000, dueDate: d('2026-11-05'), cadence: 'MONTHLY' }], transactions: spend('food', '2026-11-03', 1_000_000, 2) })
    const proposal = recommendBudget(s, d('2026-12-01'))!
    expect(proposal.rollsForward).toBe(true)
    expect(proposal.target).toEqual({ startDate: '2026-12-01', endDate: '2026-12-31' })
    expect(proposal.items.find(i => i.categoryId === 'bills')).toMatchObject({ suggested: 1_200_000, reason: 'COMMITTED' })
  })

  it('scales flexible suggestions down to fit the total and protects commitments', () => {
    const s = snap({ plannedExpenses: [{ id: 'rent', name: 'Rent', categoryId: 'bills', amount: 1_000_000, dueDate: d('2026-11-05'), cadence: 'MONTHLY' }], transactions: [...spend('food', '2026-11-03', 1_500_000, 4), ...spend('fun', '2026-11-03', 800_000, 4)] })
    const proposal = recommendBudget(s, d('2026-12-01'), { maxChange: 1 })!
    expect(proposal.totalSuggested).toBeLessThanOrEqual(3_000_000)
    expect(proposal.items.find(i => i.categoryId === 'bills')!.suggested).toBe(1_000_000)
    expect(proposal.items.filter(i => i.scaled).length).toBeGreaterThan(0)
    expect(proposal.overTotal).toBe(0)
  })

  it('follows a renamed category because it matches by id', () => {
    const s = snap({ transactions: spend('food', '2026-11-03', 1_100_000, 2) }, [{ ...flex('food', 1_000_000), name: 'Eating out' }, bills])
    expect(item(s, '2026-12-01', 'food').reason).toBe('OVERSPENT')
  })

  it('learns from the previous month when the new cycle has already started', () => {
    const s = snap({ period: { ...snap().period!, startDate: d('2026-12-01'), endDate: d('2026-12-31') }, transactions: spend('food', '2026-11-03', 1_100_000, 2) })
    const proposal = recommendBudget(s, d('2026-12-03'))!
    expect(proposal.rollsForward).toBe(false)
    expect(proposal.basis).toEqual({ startDate: '2026-11-01', endDate: '2026-11-30' })
    expect(proposal.items.find(i => i.categoryId === 'food')!.suggested).toBe(1_160_000)
  })
})
