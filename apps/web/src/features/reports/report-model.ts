import type { BudgetOverview, DateOnly, Transaction } from '@kinsen/budget-domain'
import { addDays, daysBetween } from '@kinsen/budget-domain/date-only'
import { transactionsInWindow, type DateWindow } from '../export/export-data'

export type CategoryRow = { id: string; name: string; color: string; allocation: number; spent: number; share: number }
/** `amount` is everyday spending when commitments are separate, otherwise everything; `commitment` is only filled when separate. */
export type DailyPoint = { date: DateOnly; amount: number; commitment: number }
export type CommitmentMode = 'mixed' | 'separate'
export type Comparison = { previousSpent: number; delta: number; deltaPct: number | null; previousLabel: string }
export type CommitmentTotals = { paid: number; outstanding: number; overdue: number }

export type ReportView = {
  window: DateWindow
  totalSpent: number
  count: number
  days: number
  dailyAverage: number
  topCategory: CategoryRow | null
  categories: CategoryRow[]
  daily: DailyPoint[]
  top: Transaction[]
  comparison: Comparison | null
  commitments: CommitmentTotals
  mode: CommitmentMode
  /** Spending that paid a planned commitment in this window, whichever mode is on. */
  commitmentSpent: number
}

/** Longest range for which empty days are filled in, so the daily chart stays readable. */
const MAX_FILLED_DAYS = 366

export function customWindow(from: DateOnly, to: DateOnly): DateWindow {
  const [start, end] = from <= to ? [from, to] : [to, from]
  return { from: start, to: end, label: `${start} to ${end}` }
}

export function buildReportView(overview: BudgetOverview, window: DateWindow, topLimit = 10, mode: CommitmentMode = 'mixed'): ReportView {
  const snapshot = overview.snapshot
  const everything = transactionsInWindow(snapshot, window)
  const isCommitment = (item: Transaction) => Boolean(item.plannedExpenseId)
  const commitmentSpent = everything.filter(isCommitment).reduce((sum, item) => sum + item.amount, 0)
  const separate = mode === 'separate'
  const inWindow = separate ? everything.filter((item) => !isCommitment(item)) : everything
  const commitmentByDay = new Map<DateOnly, number>()
  if (separate) for (const item of everything) if (isCommitment(item)) commitmentByDay.set(item.date, (commitmentByDay.get(item.date) ?? 0) + item.amount)
  const totalSpent = inWindow.reduce((sum, item) => sum + item.amount, 0)

  const spentByCategory = new Map<string, number>()
  const spentByDay = new Map<DateOnly, number>()
  for (const item of inWindow) {
    spentByCategory.set(item.categoryId, (spentByCategory.get(item.categoryId) ?? 0) + item.amount)
    spentByDay.set(item.date, (spentByDay.get(item.date) ?? 0) + item.amount)
  }

  const categories: CategoryRow[] = snapshot.categories
    .map((category) => {
      const spent = spentByCategory.get(category.id) ?? 0
      return { id: category.id, name: category.name, color: category.color, allocation: category.allocation, spent, share: totalSpent > 0 ? spent / totalSpent : 0 }
    })
    .sort((a, b) => b.spent - a.spent)
  // Spending on a category that no longer exists still counts toward the total.
  const knownIds = new Set(snapshot.categories.map((category) => category.id))
  const orphaned = [...spentByCategory].filter(([id]) => !knownIds.has(id)).reduce((sum, [, spent]) => sum + spent, 0)
  if (orphaned > 0) categories.push({ id: 'uncategorized', name: 'Uncategorized', color: '#8A8A80', allocation: 0, spent: orphaned, share: orphaned / totalSpent })

  const sortedDates = [...new Set([...spentByDay.keys(), ...commitmentByDay.keys()])].sort()
  const first = window.from ?? sortedDates[0] ?? null
  const last = window.to ?? sortedDates[sortedDates.length - 1] ?? null
  const days = first && last ? daysBetween(first, last) + 1 : 0

  const daily: DailyPoint[] = []
  if (first && last && days > 0 && days <= MAX_FILLED_DAYS) {
    for (let offset = 0; offset < days; offset += 1) {
      const date = addDays(first, offset)
      daily.push({ date, amount: spentByDay.get(date) ?? 0, commitment: commitmentByDay.get(date) ?? 0 })
    }
  } else {
    for (const date of sortedDates) daily.push({ date, amount: spentByDay.get(date) ?? 0, commitment: commitmentByDay.get(date) ?? 0 })
  }

  let comparison: Comparison | null = null
  if (window.from && window.to && days > 0) {
    const previousTo = addDays(window.from, -1)
    const previousFrom = addDays(window.from, -days)
    const previousSpent = snapshot.transactions
      .filter((item) => item.date >= previousFrom && item.date <= previousTo && !(separate && isCommitment(item)))
      .reduce((sum, item) => sum + item.amount, 0)
    comparison = {
      previousSpent,
      delta: totalSpent - previousSpent,
      deltaPct: previousSpent > 0 ? (totalSpent - previousSpent) / previousSpent : null,
      previousLabel: `${previousFrom} to ${previousTo}`,
    }
  }

  const inRange = overview.occurrences.filter((occurrence) => (!window.from || occurrence.dueDate >= window.from) && (!window.to || occurrence.dueDate <= window.to))
  const commitments: CommitmentTotals = {
    paid: inRange.reduce((sum, item) => sum + item.fulfilledAmount, 0),
    outstanding: inRange.reduce((sum, item) => sum + item.outstandingAmount, 0),
    overdue: inRange.filter((item) => item.outstandingAmount > 0 && item.dueDate < overview.today).reduce((sum, item) => sum + item.outstandingAmount, 0),
  }

  return {
    window,
    totalSpent,
    count: inWindow.length,
    days,
    dailyAverage: days > 0 ? Math.round(totalSpent / days) : 0,
    topCategory: categories.find((row) => row.spent > 0) ?? null,
    categories,
    daily,
    top: [...inWindow].sort((a, b) => b.amount - a.amount).slice(0, topLimit),
    comparison,
    commitments,
    mode,
    commitmentSpent,
  }
}
