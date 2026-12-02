import { describe, expect, it } from 'vitest'
import { calculateOverview } from './engine.js'
import { addDays } from './date-only.js'
import { defaultEssentialIds, weeklyPace } from './pace.js'
import { createSampleSnapshot } from './sample.js'
import type { BudgetSnapshot, DateOnly, Transaction } from './model.js'

const today = '2026-12-10' as DateOnly

function base(): BudgetSnapshot {
  const sample = createSampleSnapshot(today)
  return { ...sample, period: { ...sample.period!, startDate: '2026-12-01' as DateOnly, endDate: '2026-12-31' as DateOnly, isSample: false }, transactions: [], plannedExpenses: [], subscriptions: [] }
}
const discretionary = (snapshot: BudgetSnapshot) => snapshot.categories.find((c) => !defaultEssentialIds(snapshot.categories).includes(c.id))!
const tx = (snapshot: BudgetSnapshot, date: DateOnly, amount: number, extra: Partial<Transaction> = {}): Transaction =>
  ({ id: `t-${date}-${amount}-${Math.random()}`, description: 'x', categoryId: discretionary(snapshot).id, amount, date, ...extra })

describe('weeklyPace', () => {
  it('is hidden for the sample budget and when there is no period', () => {
    expect(weeklyPace(createSampleSnapshot(today), today)).toBeNull()
    expect(weeklyPace({ ...base(), period: null }, today)).toBeNull()
  })

  it('returns seven days ending today with today still in progress', () => {
    const result = weeklyPace(base(), today)!
    expect(result.days.map((d) => d.date)).toEqual(Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)))
    expect(result.days.at(-1)!.status).toBe('today')
  })

  it('marks a logged day under that morning’s number on pace, and over it off pace', () => {
    const s = base()
    const day = addDays(today, -2)
    const morning = calculateOverview(s, day).safeToSpendToday
    const under = { ...s, transactions: [tx(s, day, Math.floor(morning / 2))] }
    expect(weeklyPace(under, today)!.days.find((d) => d.date === day)!.status).toBe('on_pace')
    const over = { ...s, transactions: [tx(s, day, morning + 1)] }
    expect(weeklyPace(over, today)!.days.find((d) => d.date === day)!.status).toBe('off_pace')
  })

  it('treats a day with nothing logged as unknown, not a win, unless marked nothing spent', () => {
    const s = base()
    const day = addDays(today, -1)
    expect(weeklyPace(s, today)!.days.find((d) => d.date === day)!.status).toBe('unknown')
    expect(weeklyPace(s, today, { noSpendDays: [day] })!.days.find((d) => d.date === day)!.status).toBe('on_pace')
  })

  it('gives no credit for entries made long after the day (backdating)', () => {
    const s = base()
    const day = addDays(today, -3)
    const late = { ...s, transactions: [tx(s, day, 1000, { createdAt: Date.now() + 10 * 24 * 3600 * 1000 })] }
    expect(weeklyPace(late, today)!.days.find((d) => d.date === day)!.status).toBe('unknown')
  })

  it('ignores essential categories so cutting groceries earns nothing and spending on them costs nothing', () => {
    const s = base()
    const day = addDays(today, -1)
    const essentialCategory = s.categories.find((c) => defaultEssentialIds(s.categories).includes(c.id))!
    const withEssential = { ...s, transactions: [{ ...tx(s, day, 99_999_999), categoryId: essentialCategory.id }] }
    const found = weeklyPace(withEssential, today)!.days.find((d) => d.date === day)!
    expect(found.spent).toBe(0)
    expect(found.status).toBe('on_pace')
  })

  it('marks days before the budget period as outside', () => {
    const s = base()
    const early = { ...s, period: { ...s.period!, startDate: addDays(today, -2) } }
    expect(weeklyPace(early, today)!.days[0]!.status).toBe('outside')
  })

  it('keeps the plan only with at least four counted days and no overdue commitment', () => {
    const s = base()
    const days = [1, 2, 3, 4].map((n) => addDays(today, -n))
    const logged = { ...s, transactions: days.map((d) => tx(s, d, 1)) }
    expect(weeklyPace(logged, today)!.keptPlan).toBe(true)
    expect(weeklyPace(s, today)!.keptPlan).toBe(false)
    const billCategory = s.categories.find((c) => c.mode !== 'DAILY')!
    const overdue = { ...logged, plannedExpenses: [{ id: 'pe', name: 'Rent', categoryId: billCategory.id, amount: 1000, dueDate: '2026-12-02' as DateOnly, cadence: null }] } as BudgetSnapshot
    expect(calculateOverview(overdue, today).occurrences.some((o) => o.outstandingAmount > 0 && o.dueDate < today)).toBe(true)
    expect(weeklyPace(overdue, today)!.keptPlan).toBe(false)
  })

  it('counts a streak of consecutive days within the number, ending yesterday, and exposes a health score', () => {
    const s = base()
    const noSpendDays = [1, 2, 3].map((n) => addDays(today, -n))
    const result = weeklyPace(s, today, { noSpendDays })!
    expect(result.streak).toBe(3)
    expect(result.bestStreak).toBe(3)
    expect(result.health).toBe(100)
    // A day above the number ends the streak but the best run is remembered.
    const blown = { ...s, transactions: [tx(s, addDays(today, -1), 99_999_999)] }
    const after = weeklyPace(blown, today, { noSpendDays: [addDays(today, -2), addDays(today, -3)] })!
    expect(after.streak).toBe(0)
    expect(after.bestStreak).toBe(2)
    expect(after.health).toBe(67)
    expect(weeklyPace(s, today)!.health).toBeNull()
  })
})
