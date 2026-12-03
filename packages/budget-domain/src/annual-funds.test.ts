import { describe, expect, it } from 'vitest'
import { calculateAnnualFunds, type BudgetSnapshot, type PlannedExpense, type Transaction } from './index.js'

const TODAY = '2026-12-03'

function snap(planned: PlannedExpense[], transactions: Transaction[] = []): BudgetSnapshot {
  return {
    period: null,
    categories: [{ id: 'home', name: 'Home', mode: 'SCHEDULED', bucket: 'PLANNED', allocation: 0, color: 'x' }],
    plannedExpenses: planned, transactions, subscriptions: [],
  }
}
const yearly = (id: string, dueDate: string, amount: number, extra: Partial<PlannedExpense> = {}): PlannedExpense =>
  ({ id, name: id, categoryId: 'home', amount, dueDate, cadence: 'YEARLY', ...extra })
const paid = (id: string, date: string, amount: number): Transaction =>
  ({ id: `t-${id}-${date}-${amount}`, description: 'x', categoryId: 'home', amount, date, plannedExpenseId: id, plannedOccurrenceDate: date })

describe('calculateAnnualFunds', () => {
  it('returns empty totals without yearly commitments', () => {
    const result = calculateAnnualFunds(snap([
      { id: 'm', name: 'm', categoryId: 'home', amount: 100, dueDate: '2026-12-10', cadence: 'MONTHLY' },
      { id: 'q', name: 'q', categoryId: 'home', amount: 100, dueDate: '2026-12-10', cadence: 'QUARTERLY' },
      { id: 'o', name: 'o', categoryId: 'home', amount: 100, dueDate: '2026-12-10', cadence: null },
    ]), TODAY)
    expect(result).toEqual({ funds: [], totalMonthlySetAside: 0, totalAnnual: 0 })
  })

  it('computes months, set-aside rounded up, and sorts by due date', () => {
    const result = calculateAnnualFunds(snap([
      yearly('tax', '2024-06-15', 1_000_000), yearly('insurance', '2025-03-01', 1_200_001),
    ]), TODAY)
    expect(result.funds.map((f) => f.plannedExpenseId)).toEqual(['insurance', 'tax'])
    const [insurance, tax] = result.funds
    expect(insurance).toMatchObject({ nextDueDate: '2027-03-01', daysUntilDue: 88, monthsUntilDue: 3, monthlySetAside: 400_001, alreadyPaidThisCycle: 0 })
    expect(tax).toMatchObject({ nextDueDate: '2027-06-15', daysUntilDue: 194, monthsUntilDue: 7, monthlySetAside: 142_858 })
    expect(result.totalAnnual).toBe(2_200_001)
    expect(result.totalMonthlySetAside).toBe(542_859)
  })

  it('handles a fund due today with a minimum of one month', () => {
    const [fund] = calculateAnnualFunds(snap([yearly('eid', '2025-12-03', 3_000_000)]), TODAY).funds
    expect(fund).toMatchObject({ nextDueDate: '2026-12-03', daysUntilDue: 0, monthsUntilDue: 1, monthlySetAside: 3_000_000 })
  })

  it('skips a fully paid due occurrence and uses next year', () => {
    const [fund] = calculateAnnualFunds(snap([yearly('eid', '2025-12-03', 3_000_000)], [paid('eid', '2026-12-03', 3_000_000)]), TODAY).funds
    expect(fund).toMatchObject({ nextDueDate: '2027-12-03', daysUntilDue: 365, monthsUntilDue: 12, monthlySetAside: 250_000 })
  })

  it('reduces the set-aside by a partial payment', () => {
    const [fund] = calculateAnnualFunds(snap([yearly('eid', '2026-12-23', 3_000_000)], [paid('eid', '2026-12-23', 1_000_000)]), TODAY).funds
    expect(fund).toMatchObject({ amount: 3_000_000, alreadyPaidThisCycle: 1_000_000, monthsUntilDue: 1, monthlySetAside: 2_000_000 })
  })

  it('ignores payments linked to other occurrences', () => {
    const [fund] = calculateAnnualFunds(snap([yearly('eid', '2026-12-23', 3_000_000)], [paid('eid', '2025-12-23', 3_000_000)]), TODAY).funds
    expect(fund?.alreadyPaidThisCycle).toBe(0)
  })

  it('skips zero-amount funds', () => {
    expect(calculateAnnualFunds(snap([yearly('free', '2027-01-01', 0)]), TODAY).funds).toEqual([])
  })

  it('keeps leap-day anchors on Feb 28 in common years and Feb 29 in leap years', () => {
    expect(calculateAnnualFunds(snap([yearly('leap', '2024-02-29', 120_000)]), TODAY).funds[0]?.nextDueDate).toBe('2027-02-28')
    expect(calculateAnnualFunds(snap([yearly('leap', '2024-02-29', 120_000)]), '2027-12-03').funds[0]?.nextDueDate).toBe('2028-02-29')
  })

  it('handles a future anchor and honours end dates', () => {
    expect(calculateAnnualFunds(snap([yearly('later', '2027-09-01', 1_200_000)]), TODAY).funds[0]?.nextDueDate).toBe('2027-09-01')
    expect(calculateAnnualFunds(snap([yearly('ended', '2024-05-01', 1_200_000, { endDate: '2026-12-31' })]), TODAY).funds).toEqual([])
  })

  it('keeps an unpaid occurrence from the last 60 days as overdue, first in the list', () => {
    const { funds } = calculateAnnualFunds(snap([yearly('soon', '2026-12-20', 1_200_000), yearly('late', '2025-10-20', 900_000)]), TODAY)
    expect(funds.map((f) => f.plannedExpenseId)).toEqual(['late', 'soon'])
    expect(funds[0]).toMatchObject({ nextDueDate: '2026-10-20', daysUntilDue: -44, monthsUntilDue: 1, monthlySetAside: 900_000, overdue: true })
    expect(funds[1]?.overdue).toBe(false)
  })

  it('rolls a fully paid past occurrence to next year', () => {
    const [fund] = calculateAnnualFunds(snap([yearly('late', '2025-10-20', 900_000)], [paid('late', '2026-10-20', 900_000)]), TODAY).funds
    expect(fund).toMatchObject({ nextDueDate: '2027-10-20', overdue: false })
  })

  it('ignores unpaid occurrences more than 60 days ago', () => {
    const [fund] = calculateAnnualFunds(snap([yearly('old', '2025-10-03', 900_000)]), TODAY).funds
    expect(fund).toMatchObject({ nextDueDate: '2027-10-03', overdue: false })
  })

  it('counts an occurrence exactly 60 days ago as overdue', () => {
    expect(calculateAnnualFunds(snap([yearly('edge', '2025-10-04', 900_000)]), TODAY).funds[0]).toMatchObject({ nextDueDate: '2026-10-04', daysUntilDue: -60, overdue: true })
  })
})
