import type { BudgetOverview, BudgetSnapshot, DateOnly, Transaction } from '@kinsen/budget-domain'
import { addDays } from '@kinsen/budget-domain/date-only'
import { compareTransactionsNewestFirst } from '../../shared/format/date'
import { buildReportView } from '../reports/report-model'

export type ExportRange = 'PERIOD' | 'LAST_30' | 'ALL'

export const exportRangeOptions: { value: ExportRange; label: string }[] = [
  { value: 'PERIOD', label: 'This budget period' },
  { value: 'LAST_30', label: 'Last 30 days' },
  { value: 'ALL', label: 'All time' },
]

export type DateWindow = { from: DateOnly | null; to: DateOnly | null; label: string }

/** PDF fonts only cover basic Latin, so amounts use plain ASCII and id-ID grouping. */
export function pdfIdr(amount: number): string {
  const sign = amount < 0 ? '-' : ''
  return `${sign}Rp ${Math.abs(Math.round(amount)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
}

export function resolveWindow(range: ExportRange, snapshot: BudgetSnapshot, today: DateOnly): DateWindow {
  if (range === 'PERIOD' && snapshot.period) return { from: snapshot.period.startDate, to: snapshot.period.endDate, label: `${snapshot.period.startDate} to ${snapshot.period.endDate}` }
  if (range === 'LAST_30') return { from: addDays(today, -29), to: today, label: `${addDays(today, -29)} to ${today}` }
  return { from: null, to: null, label: 'All time' }
}

export function transactionsInWindow(snapshot: BudgetSnapshot, window: DateWindow): Transaction[] {
  return snapshot.transactions
    .filter((item) => (!window.from || item.date >= window.from) && (!window.to || item.date <= window.to))
    .sort(compareTransactionsNewestFirst)
}

function timeOf(timestamp?: number): string {
  if (timestamp == null) return ''
  const date = new Date(timestamp)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export type MutationsData = { window: DateWindow; head: string[]; rows: string[][]; total: number; count: number }

export function buildMutations(snapshot: BudgetSnapshot, window: DateWindow): MutationsData {
  const categoryNames = new Map(snapshot.categories.map((category) => [category.id, category.name]))
  const items = transactionsInWindow(snapshot, window)
  return {
    window,
    head: ['Date', 'Time', 'Description', 'Category', 'Amount'],
    rows: items.map((item) => [item.date, timeOf(item.createdAt), item.description, categoryNames.get(item.categoryId) ?? 'Uncategorized', `-${pdfIdr(item.amount)}`]),
    total: items.reduce((sum, item) => sum + item.amount, 0),
    count: items.length,
  }
}

export type ReportData = {
  window: DateWindow
  summary: [string, string][]
  categoryHead: string[]
  categoryRows: string[][]
  commitmentHead: string[]
  commitmentRows: string[][]
  topHead: string[]
  topRows: string[][]
}

export function buildReport(overview: BudgetOverview, window: DateWindow): ReportData {
  // The Reports screen and the PDF share one model so their numbers cannot drift apart.
  const view = buildReportView(overview, window)
  const snapshot = overview.snapshot
  const period = snapshot.period
  const categoryNames = new Map(snapshot.categories.map((category) => [category.id, category.name]))
  const summary: [string, string][] = [
    ['Report range', window.label],
    ['Spent in range', pdfIdr(view.totalSpent)],
    ['Transactions', String(view.count)],
    ['Daily average', pdfIdr(view.dailyAverage)],
  ]
  if (view.comparison) {
    const { delta, deltaPct, previousLabel } = view.comparison
    summary.push([`Change vs ${previousLabel}`, `${delta > 0 ? '+' : delta < 0 ? '-' : ''}${pdfIdr(Math.abs(delta))}${deltaPct === null ? '' : ` (${delta > 0 ? '+' : ''}${(deltaPct * 100).toFixed(1)}%)`}`])
  }
  if (period) {
    summary.push(
      ['Budget period', `${period.startDate} to ${period.endDate}`],
      ['Total budget', pdfIdr(period.totalAmount)],
      ['Protected reserve', pdfIdr(period.reserveAmount)],
      ['Spent this period', pdfIdr(overview.actualSpent)],
      ['Outstanding commitments', pdfIdr(overview.outstandingCommitments)],
      ['Safe to spend today', pdfIdr(overview.safeToSpendToday)],
      ['Days left', `${overview.remainingDays} of ${overview.totalDays}`],
    )
  }
  const spentById = new Map(view.categories.map((row) => [row.id, row.spent]))
  return {
    window,
    summary,
    categoryHead: ['Category', 'Allocation', 'Spent (range)', 'Committed', 'Remaining'],
    categoryRows: overview.categorySummaries.map((item) => [
      item.category.name, pdfIdr(item.category.allocation), pdfIdr(spentById.get(item.category.id) ?? 0), pdfIdr(item.committed), pdfIdr(item.remainingAllocation),
    ]),
    commitmentHead: ['Due', 'Commitment', 'Category', 'Outstanding'],
    commitmentRows: overview.upcomingCommitments.map((item) => [item.dueDate, item.name, categoryNames.get(item.categoryId) ?? 'Uncategorized', pdfIdr(item.outstandingAmount)]),
    topHead: ['Date', 'Description', 'Category', 'Amount'],
    topRows: view.top.map((item) => [item.date, item.description, categoryNames.get(item.categoryId) ?? 'Uncategorized', pdfIdr(item.amount)]),
  }
}
