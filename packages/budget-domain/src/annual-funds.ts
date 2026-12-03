import type { BudgetSnapshot, DateOnly, PlannedExpenseId } from './model.js'
import { addDays, daysBetween } from './date-only.js'
import { parseDateOnly } from './date.js'
import { recurrenceDates } from './recurrence.js'

const AVERAGE_DAYS_PER_MONTH = 30.44
/** How far back an unpaid occurrence still counts as overdue. */
const OVERDUE_WINDOW_DAYS = 60

export interface AnnualFund {
  plannedExpenseId: PlannedExpenseId
  name: string
  /** Full amount of the yearly bill. */
  amount: number
  nextDueDate: DateOnly
  daysUntilDue: number
  /** ceil(daysUntilDue / 30.44), never below 1. */
  monthsUntilDue: number
  /** Whole rupiah to set aside each month for what is still unpaid, rounded up. */
  monthlySetAside: number
  /** Amount already paid toward the upcoming due date through linked transactions. */
  alreadyPaidThisCycle: number
  /** True when the due date has passed (within the last 60 days) and the bill is still unpaid. */
  overdue: boolean
}

export interface AnnualFundsSummary {
  funds: AnnualFund[]
  totalMonthlySetAside: number
  totalAnnual: number
}

/**
 * Sinking-fund view of yearly planned expenses. Derived from the snapshot only.
 * A due date already fully paid through linked transactions is skipped in favour of next year's.
 * An unpaid occurrence due within the last 60 days is kept as an overdue fund (negative daysUntilDue, 1 month,
 * full outstanding amount) and sorts first; older unpaid occurrences are ignored.
 */
export function calculateAnnualFunds(snapshot: BudgetSnapshot, today: DateOnly): AnnualFundsSummary {
  parseDateOnly(today)
  const funds: AnnualFund[] = []
  for (const expense of snapshot.plannedExpenses) {
    if (expense.cadence !== 'YEARLY' || !(expense.amount > 0)) continue
    const horizon = addDays(today, 800)
    const last = expense.endDate && expense.endDate < horizon ? expense.endDate : horizon
    if (last < addDays(today, -OVERDUE_WINDOW_DAYS)) continue
    const from = addDays(today, -OVERDUE_WINDOW_DAYS)
    for (const dueDate of recurrenceDates(expense.dueDate, 'YEARLY', from, last)) {
      const paid = Math.min(expense.amount, snapshot.transactions
        .filter((t) => t.plannedExpenseId === expense.id && t.plannedOccurrenceDate === dueDate)
        .reduce((sum, t) => sum + t.amount, 0))
      const outstanding = expense.amount - paid
      if (outstanding <= 0) continue
      const daysUntilDue = daysBetween(today, dueDate)
      const overdue = daysUntilDue < 0
      const monthsUntilDue = overdue ? 1 : Math.max(1, Math.ceil(daysUntilDue / AVERAGE_DAYS_PER_MONTH))
      funds.push({
        plannedExpenseId: expense.id, name: expense.name, amount: expense.amount, nextDueDate: dueDate,
        daysUntilDue, monthsUntilDue, monthlySetAside: Math.ceil(outstanding / monthsUntilDue), alreadyPaidThisCycle: paid, overdue,
      })
      break
    }
  }
  funds.sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.nextDueDate.localeCompare(b.nextDueDate) || a.name.localeCompare(b.name))
  return {
    funds,
    totalMonthlySetAside: funds.reduce((sum, f) => sum + f.monthlySetAside, 0),
    totalAnnual: funds.reduce((sum, f) => sum + f.amount, 0),
  }
}
