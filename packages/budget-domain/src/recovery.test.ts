import { describe, expect, it } from 'vitest'
import { applyRecoveryMoves, planRecovery } from './recovery.js'
import { calculateOverview } from './engine.js'
import { createSampleSnapshot } from './sample.js'

function overspentSnapshot() {
  const snapshot = createSampleSnapshot('2026-10-08')
  snapshot.transactions.push({ id: 'big', description: 'Dinner', categoryId: 'food', amount: 3_000_000, date: '2026-10-08' })
  return snapshot
}

describe('planRecovery', () => {
  it('covers an over-spent category from categories with spare room', () => {
    const overview = calculateOverview(overspentSnapshot(), '2026-10-08')
    expect(overview.health).toBe('OVER_BUDGET')
    const plan = planRecovery(overview)
    expect(plan.needs).toHaveLength(1)
    expect(plan.needs[0]).toMatchObject({ over: 425_000, covered: 425_000 })
    expect(plan.uncovered).toBe(0)
    expect(plan.moves.every(m => m.to === 'food' && m.from !== 'RESERVE')).toBe(true)
    // Same-bucket donors come first.
    expect(plan.moves[0]?.from).toBe('personal')
  })

  it('only touches the reserve when asked', () => {
    const snapshot = overspentSnapshot()
    snapshot.categories = snapshot.categories.map(c => (c.id === 'food' ? { ...c, allocation: 0 } : c))
    snapshot.period = { ...snapshot.period!, flexibleAllocation: 3_000_000, reserveAmount: 4_000_000 }
    snapshot.categories = snapshot.categories.map(c => (c.id === 'home' ? { ...c, allocation: 0 } : c.id === 'subscriptions' ? { ...c, allocation: 0 } : c.id === 'personal' ? { ...c, allocation: 0 } : c.id === 'transport' ? { ...c, allocation: 0 } : c))
    snapshot.period = { ...snapshot.period, flexibleAllocation: 0, plannedAllocation: 0, totalAmount: 12_000_000, reserveAmount: 12_000_000 }
    snapshot.plannedExpenses = []
    const overview = calculateOverview(snapshot, '2026-10-08')
    const without = planRecovery(overview)
    expect(without.uncovered).toBe(3_575_000)
    expect(without.reserveUsed).toBe(0)
    const withReserve = planRecovery(overview, { useReserve: true })
    expect(withReserve.uncovered).toBe(0)
    expect(withReserve.reserveUsed).toBe(3_575_000)
  })
})

describe('applyRecoveryMoves', () => {
  it('keeps the budget valid and the total unchanged', () => {
    const snapshot = overspentSnapshot()
    const plan = planRecovery(calculateOverview(snapshot, '2026-10-08'))
    const { period, categories } = applyRecoveryMoves(snapshot.period!, snapshot.categories, plan.moves)
    expect(period.totalAmount).toBe(snapshot.period!.totalAmount)
    const next = calculateOverview({ ...snapshot, period, categories }, '2026-10-08')
    expect(next.categorySummaries.some(s => s.overspent)).toBe(false)
  })

  it('moves reserve into a category and lowers the reserve', () => {
    const snapshot = createSampleSnapshot('2026-10-08')
    const { period, categories } = applyRecoveryMoves(snapshot.period!, snapshot.categories, [{ from: 'RESERVE', to: 'food', amount: 200_000 }])
    expect(period.reserveAmount).toBe(800_000)
    expect(period.flexibleAllocation).toBe(6_200_000)
    expect(categories.find(c => c.id === 'food')?.allocation).toBe(3_200_000)
  })

  it('rejects moves that exceed the source', () => {
    const snapshot = createSampleSnapshot('2026-10-08')
    expect(() => applyRecoveryMoves(snapshot.period!, snapshot.categories, [{ from: 'RESERVE', to: 'food', amount: 9_000_000 }])).toThrow()
  })
})
