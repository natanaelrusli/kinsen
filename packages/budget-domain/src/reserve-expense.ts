import type { BudgetPeriod, DateOnly } from './model.js'

export interface ReserveExpense {
  id: string
  date: DateOnly
  amount: number
  description: string
}

/**
 * Pays an expense straight from Cold money. Both the Cold money and the total shrink by the same
 * amount, so category allocations, actual spending and Safe to spend stay exactly as they were.
 */
export function spendFromReserve(period: BudgetPeriod, expense: ReserveExpense): BudgetPeriod {
  const description = expense.description.trim()
  if (!Number.isSafeInteger(expense.amount) || expense.amount <= 0) throw new Error('Enter a positive whole amount.')
  if (!description) throw new Error('Add what this expense was for.')
  if (description.length > 100) throw new Error('Keep the description under 100 characters.')
  if (expense.amount > period.reserveAmount) throw new Error('Not enough Cold money to cover this expense.')
  const reserveAmount = period.reserveAmount - expense.amount
  const entry = { id: expense.id, date: expense.date, change: -expense.amount, reserveAfter: reserveAmount, reason: 'EXPENSE' as const, note: description }
  return { ...period, totalAmount: period.totalAmount - expense.amount, reserveAmount, isSample: false, reserveLog: [...(period.reserveLog ?? []), entry].slice(-100) }
}
