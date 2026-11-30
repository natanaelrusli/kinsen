import type { BudgetOverview, BudgetPeriod, Category, CategoryId } from './model.js'

export type RecoverySource = CategoryId | 'RESERVE'

export interface RecoveryMove {
  from: RecoverySource
  to: CategoryId
  amount: number
}

export interface RecoveryNeed {
  category: Category
  /** Amount spent beyond the category allocation. */
  over: number
  /** Part of `over` that the plan covers. */
  covered: number
}

export interface RecoveryDonor {
  category: Category
  /** Allocation that is neither spent nor needed for unpaid commitments. */
  spare: number
}

export interface RecoveryPlan {
  needs: RecoveryNeed[]
  moves: RecoveryMove[]
  /** Over-allocation the plan cannot cover. */
  uncovered: number
  /** Total taken from the protected reserve by this plan. */
  reserveUsed: number
  /** Reserve still available to cover `uncovered`. */
  reserveAvailable: number
  /** How far total spending has gone into the protected reserve (0 when it has not). */
  reserveBreach: number
  donors: RecoveryDonor[]
}

/**
 * Suggests how to cover over-spent categories. Spare money moves from categories with room left,
 * preferring the same bucket, so bucket totals stay stable. The protected reserve is only used
 * when `useReserve` is set, because releasing it is the user's call.
 */
export function planRecovery(overview: BudgetOverview, options: { useReserve?: boolean } = {}): RecoveryPlan {
  const period = overview.snapshot.period
  const reserveAvailable = period?.reserveAmount ?? 0
  const spendable = period ? period.totalAmount - period.reserveAmount : 0
  const reserveBreach = Math.max(0, overview.actualSpent - spendable)
  const over = overview.categorySummaries.filter(s => s.overspent).map(s => ({ category: s.category, over: s.spent - s.category.allocation }))
  const donors: RecoveryDonor[] = overview.categorySummaries
    .filter(s => !s.overspent)
    .map(s => ({ category: s.category, spare: Math.max(0, s.category.allocation - s.spent - s.committed) }))
    .filter(d => d.spare > 0)
    .sort((a, b) => b.spare - a.spare)
  const remaining = new Map(donors.map(d => [d.category.id, d.spare]))
  const moves: RecoveryMove[] = []
  const needs: RecoveryNeed[] = []
  let reserveLeft = options.useReserve ? reserveAvailable : 0
  for (const need of over.sort((a, b) => b.over - a.over)) {
    let left = need.over
    const ordered = [...donors].sort((a, b) => Number(b.category.bucket === need.category.bucket) - Number(a.category.bucket === need.category.bucket) || b.spare - a.spare)
    for (const donor of ordered) {
      if (left === 0) break
      const take = Math.min(left, remaining.get(donor.category.id) ?? 0)
      if (take <= 0) continue
      moves.push({ from: donor.category.id, to: need.category.id, amount: take })
      remaining.set(donor.category.id, (remaining.get(donor.category.id) ?? 0) - take)
      left -= take
    }
    if (left > 0 && reserveLeft > 0) {
      const take = Math.min(left, reserveLeft)
      moves.push({ from: 'RESERVE', to: need.category.id, amount: take })
      reserveLeft -= take
      left -= take
    }
    needs.push({ ...need, covered: need.over - left })
  }
  const merged = mergeMoves(moves)
  const uncovered = needs.reduce((sum, n) => sum + n.over - n.covered, 0)
  const reserveUsed = merged.filter(m => m.from === 'RESERVE').reduce((sum, m) => sum + m.amount, 0)
  return { needs, moves: merged, uncovered, reserveUsed, reserveAvailable, reserveBreach, donors }
}

function mergeMoves(moves: RecoveryMove[]): RecoveryMove[] {
  const byKey = new Map<string, RecoveryMove>()
  for (const move of moves) {
    const key = `${move.from}>${move.to}`
    const existing = byKey.get(key)
    if (existing) existing.amount += move.amount
    else byKey.set(key, { ...move })
  }
  return [...byKey.values()]
}

/** Applies moves to a budget. The total is unchanged and bucket allocations are re-derived from the categories. */
export function applyRecoveryMoves(period: BudgetPeriod, categories: Category[], moves: RecoveryMove[]): { period: BudgetPeriod; categories: Category[] } {
  const next = categories.map(category => ({ ...category }))
  let reserveAmount = period.reserveAmount
  for (const move of moves) {
    if (!Number.isSafeInteger(move.amount) || move.amount <= 0) throw new Error('Moves must be a positive whole amount.')
    const target = next.find(c => c.id === move.to)
    if (!target) throw new Error('Category not found.')
    if (move.from === 'RESERVE') {
      if (move.amount > reserveAmount) throw new Error('Not enough reserve to cover this move.')
      reserveAmount -= move.amount
    } else {
      const source = next.find(c => c.id === move.from)
      if (!source) throw new Error('Category not found.')
      if (move.amount > source.allocation) throw new Error(`${source.name} does not have that much allocation.`)
      source.allocation -= move.amount
    }
    target.allocation += move.amount
  }
  const bucketTotal = (bucket: Category['bucket']) => next.filter(c => c.bucket === bucket).reduce((sum, c) => sum + c.allocation, 0)
  return {
    period: { ...period, reserveAmount, flexibleAllocation: bucketTotal('FLEXIBLE'), plannedAllocation: bucketTotal('PLANNED'), isSample: false },
    categories: next,
  }
}
