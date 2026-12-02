import { calculateOverview } from './engine.js'
import { addDays } from './date-only.js'
import type { BudgetSnapshot, Category, DateOnly } from './model.js'

/** on_pace / off_pace: a logged day within / above that morning's number.
 *  unknown: nothing logged. today: still in progress. outside: before the budget period. */
export type PaceStatus = 'on_pace' | 'off_pace' | 'unknown' | 'today' | 'outside'

export interface PaceDay {
  date: DateOnly
  status: PaceStatus
  /** The safe-to-spend number the user saw that morning. */
  target: number
  /** Discretionary spending that day. */
  spent: number
}

export interface WeeklyPace {
  days: PaceDay[]
  onPaceCount: number
  /** Completed days with a known result. */
  countedDays: number
  keptPlan: boolean
  /** Consecutive completed days within the daily number, ending yesterday. */
  streak: number
  /** Longest such run in the last 30 days. */
  bestStreak: number
  /** 0-100: share of counted days within the number over the week. Null until a day is counted. */
  health: number | null
}

export interface PaceOptions {
  /** Categories that never earn or lose credit. `null` derives sensible defaults. */
  essentialCategoryIds?: readonly string[] | null
  /** Dates the user marked "nothing spent". */
  noSpendDays?: readonly string[]
}

/** Late entries (made long after the day) never earn credit, so backdating cannot manufacture wins. */
export const LATE_ENTRY_GRACE_MS = 48 * 60 * 60 * 1000

const essentialName = /food|grocer|transport|health|medic|rent|bill|home|utilit|insur|school|tuition/i

export function defaultEssentialIds(categories: readonly Category[]): string[] {
  return categories.filter((category) => category.mode === 'SCHEDULED' || category.bucket === 'PLANNED' || essentialName.test(category.name)).map((category) => category.id)
}

function endOfDay(date: DateOnly): number {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number]
  return new Date(year, month - 1, day + 1).getTime()
}

const HISTORY_DAYS = 30

/** The last seven days ending today, judged against the number the user actually saw each morning. */
export function weeklyPace(snapshot: BudgetSnapshot, today: DateOnly, options: PaceOptions = {}): WeeklyPace | null {
  const period = snapshot.period
  if (!period || period.isSample) return null
  const essential = new Set(options.essentialCategoryIds ?? defaultEssentialIds(snapshot.categories))
  const noSpend = new Set(options.noSpendDays ?? [])
  const days: PaceDay[] = []

  for (let offset = HISTORY_DAYS - 1; offset >= 0; offset -= 1) {
    const date = addDays(today, -offset)
    const onDay = snapshot.transactions.filter((item) => item.date === date)
    const spent = onDay.filter((item) => !essential.has(item.categoryId)).reduce((sum, item) => sum + item.amount, 0)
    if (date < period.startDate || date > period.endDate) { days.push({ date, status: 'outside', target: 0, spent }); continue }
    const before = { ...snapshot, transactions: snapshot.transactions.filter((item) => item.date < date) }
    const target = calculateOverview(before, date).safeToSpendToday
    if (date === today) { days.push({ date, status: 'today', target, spent }); continue }
    const logged = noSpend.has(date) || onDay.some((item) => item.createdAt === undefined || item.createdAt <= endOfDay(date) + LATE_ENTRY_GRACE_MS)
    days.push({ date, target, spent, status: !logged ? 'unknown' : spent <= target ? 'on_pace' : 'off_pace' })
  }

  let streak = 0
  let run = 0
  let bestStreak = 0
  for (const day of days) {
    if (day.status === 'on_pace') { run += 1; bestStreak = Math.max(bestStreak, run) } else if (day.status !== 'today') run = 0
  }
  for (let index = days.length - 1; index >= 0; index -= 1) {
    const day = days[index]!
    if (day.status === 'today') continue
    if (day.status !== 'on_pace') break
    streak += 1
  }
  const week = days.slice(-7)
  const counted = week.filter((day) => day.status === 'on_pace' || day.status === 'off_pace')
  const overview = calculateOverview(snapshot, today)
  const overdue = overview.occurrences.some((item) => item.outstandingAmount > 0 && item.dueDate < today)
  return {
    days: week,
    streak,
    bestStreak,
    health: counted.length === 0 ? null : Math.round((counted.filter((day) => day.status === 'on_pace').length / counted.length) * 100),
    onPaceCount: counted.filter((day) => day.status === 'on_pace').length,
    countedDays: counted.length,
    // Paying bills and logging matter as much as spending less, so under-spending alone cannot win.
    keptPlan: overview.health !== 'OVER_BUDGET' && !overdue && counted.length >= 4,
  }
}
