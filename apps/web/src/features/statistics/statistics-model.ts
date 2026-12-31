import type { BudgetSnapshot, DateOnly, Transaction } from '@kinsen/budget-domain'
import { addMonths, daysBetween, weekday } from '@kinsen/budget-domain/date-only'

/** Everyday spending and commitment payments are kept apart, so rent does not hide a change in daily habits. */
export type MonthPoint = { month: DateOnly; everyday: number; commitment: number; total: number }
export type CategoryTrend = { id: string; name: string; color: string; monthlyAverage: number; thisMonth: number; usualByNow: number }
export type WeekdayAverage = { weekday: number; average: number }
export type FrequentExpense = { description: string; count: number; total: number }

export type StatisticsView = {
  from: DateOnly
  days: number
  months: MonthPoint[]
  /** Full months before the current one; averages and "usual" amounts are based on these. */
  completedMonths: number
  monthlyAverage: number
  thisMonth: number
  /** Average spent by this day of the month in the completed months. */
  usualByNow: number
  typicalExpense: number
  noSpendDays: number
  categories: CategoryTrend[]
  weekdays: WeekdayAverage[]
  frequent: FrequentExpense[]
}

const UNCATEGORIZED = { id: 'uncategorized', name: 'Uncategorized', color: '#8A8A80' }
const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0]

const monthStart = (date: DateOnly) => `${date.slice(0, 7)}-01` as DateOnly
const sum = (items: Transaction[]) => items.reduce((total, item) => total + item.amount, 0)

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return Math.round(sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2)
}

/** Statistics over the last `monthCount` calendar months including the current one, or null when nothing was spent in them. */
export function buildStatisticsView(snapshot: BudgetSnapshot, today: DateOnly, monthCount: number): StatisticsView | null {
  const currentMonth = monthStart(today)
  const windowStart = addMonths(currentMonth, 1 - monthCount)
  const past = snapshot.transactions.filter((item) => item.date <= today)
  const items = past.filter((item) => item.date >= windowStart)
  if (items.length === 0) return null

  // Days before the first recorded expense are unknown, not zero-spend days.
  const firstRecorded = past.reduce((first, item) => (item.date < first ? item.date : first), today)
  const from = firstRecorded > windowStart ? firstRecorded : windowStart
  const days = daysBetween(from, today) + 1

  const everyday = items.filter((item) => !item.plannedExpenseId)
  const months: MonthPoint[] = []
  for (let month = monthStart(from); month <= currentMonth; month = addMonths(month, 1)) {
    const inMonth = items.filter((item) => monthStart(item.date) === month)
    const total = sum(inMonth)
    const everydayTotal = sum(inMonth.filter((item) => !item.plannedExpenseId))
    months.push({ month, everyday: everydayTotal, commitment: total - everydayTotal, total })
  }

  // A month that tracking began partway through would pull the averages down, so they start at the first full month.
  const averagedFrom = from === monthStart(from) ? from : addMonths(monthStart(from), 1)
  const completedMonths = months.filter(({ month }) => month >= averagedFrom && month < currentMonth).length
  const perMonth = (amount: number) => (completedMonths > 0 ? Math.round(amount / completedMonths) : 0)
  const compare = (group: Transaction[]) => {
    const completed = group.filter((item) => item.date >= averagedFrom && item.date < currentMonth)
    return {
      monthlyAverage: perMonth(sum(completed)),
      thisMonth: sum(group.filter((item) => item.date >= currentMonth)),
      usualByNow: perMonth(sum(completed.filter((item) => item.date.slice(8) <= today.slice(8)))),
    }
  }

  const known = new Set(snapshot.categories.map((category) => category.id))
  const categories = [...snapshot.categories, UNCATEGORIZED]
    .map(({ id, name, color }) => ({ id, name, color, group: items.filter((item) => (known.has(item.categoryId) ? item.categoryId : UNCATEGORIZED.id) === id) }))
    .filter(({ group }) => group.length > 0)
    .sort((a, b) => sum(b.group) - sum(a.group))
    .map(({ group, ...category }) => ({ ...category, ...compare(group) }))

  const weekdays = MONDAY_FIRST.map((day) => {
    // How many times this weekday occurs in `days` consecutive days starting on `from`.
    const occurrences = Math.floor((days - 1 - (day - weekday(from) + 7) % 7) / 7) + 1
    return { weekday: day, average: occurrences > 0 ? Math.round(sum(everyday.filter((item) => weekday(item.date) === day)) / occurrences) : 0 }
  })

  const byDescription = new Map<string, FrequentExpense>()
  for (const item of everyday) {
    const description = item.description.trim()
    const key = description.toLowerCase()
    const entry = byDescription.get(key) ?? { description, count: 0, total: 0 }
    byDescription.set(key, { ...entry, count: entry.count + 1, total: entry.total + item.amount })
  }

  return {
    from,
    days,
    months,
    completedMonths,
    ...compare(items),
    typicalExpense: median(everyday.map((item) => item.amount)),
    noSpendDays: days - new Set(items.map((item) => item.date)).size,
    categories,
    weekdays,
    frequent: [...byDescription.values()].filter((entry) => entry.count > 1).sort((a, b) => b.count - a.count || b.total - a.total).slice(0, 8),
  }
}
