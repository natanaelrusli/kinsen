import { addDays, daysBetweenInclusive, daysInMonth, parseDateOnly } from './date.js'
import { addMonths, compareDates, daysBetween } from './date-only.js'
import { generateOccurrences } from './engine.js'
import type { BudgetPeriod, BudgetSnapshot, Category, CategoryId, DateOnly, Transaction } from './model.js'

/**
 * End-of-cycle budget recommendation. Pure and deterministic (no LLM): history is read straight from
 * transactions by date window, and categories are matched by id, never by name.
 */

export interface DateWindow { startDate: DateOnly; endDate: DateOnly }

export type RecommendationReason = 'COMMITTED' | 'OVERSPENT' | 'UNDERUSED' | 'UNCHANGED' | 'NO_DATA'

export interface RecommendationOptions {
  /** Headroom added on top of the observed spend. Default 0.05. */
  buffer?: number
  /** A flexible category moves at most this share of its current amount per cycle. Default 0.25. */
  maxChange?: number
  /** Suggestions are rounded up to this step (whole rupiah). Default 10_000. */
  step?: number
  /** Differences smaller than this share of the current amount are left alone. Default 0.05. */
  deadBand?: number
  /** Money kept out of the plan (Cold money you set yourself). Default 0: leftover goes to Cold money. */
  reserveFloor?: number
  /** Newest first; weights for the last full cycle, the one before, and the one before that. */
  weights?: readonly number[]
}

export interface RecommendationItem {
  categoryId: CategoryId
  current: number
  suggested: number
  delta: number
  reason: RecommendationReason
  /** What the suggestion is based on, for the "why" line. */
  evidence: { spent: number; allocation: number; windows: number }
  /** A single large payment was capped so it does not repeat every cycle. */
  outlierAdjusted: boolean
  /** The move was limited to the per-cycle change cap. */
  capped: boolean
  /** The suggestion was scaled down so the plan fits the total. */
  scaled: boolean
}

export interface BudgetProposal {
  /** The finished cycle the suggestion learns from. */
  basis: DateWindow
  /** The cycle the new amounts are for. */
  target: DateWindow
  /** True when the target is a new cycle after the current one ended (dates should roll forward too). */
  rollsForward: boolean
  items: RecommendationItem[]
  totalCurrent: number
  totalSuggested: number
  /** Spendable total left over after the suggestions; stays as Cold money. */
  unallocated: number
  /** Commitments alone exceed the total by this much (0 when the plan fits). */
  overTotal: number
  /** Number of past cycles that actually informed the flexible suggestions. */
  windowsUsed: number
}

const DEFAULTS = { buffer: 0.05, maxChange: 0.25, step: 10_000, deadBand: 0.05, reserveFloor: 0, weights: [0.6, 0.3, 0.1] as readonly number[] }
/** How many days into a new cycle the proposal is still offered. */
export const PROPOSAL_WINDOW_DAYS = 7
const OUTLIER_FACTOR = 3
const OUTLIER_MIN_TRANSACTIONS = 5

const lastOfMonth = (date: DateOnly): DateOnly => { const { year, month } = parseDateOnly(date); return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(daysInMonth(year, month)).padStart(2, '0')}` as DateOnly }
const isCalendarMonth = (w: DateWindow): boolean => w.startDate.endsWith('-01') && w.endDate === lastOfMonth(w.startDate)

/** The window right before `window`: the previous calendar month for a full month, else the same length. */
export function previousWindow(window: DateWindow): DateWindow {
  if (isCalendarMonth(window)) { const startDate = addMonths(window.startDate, -1); return { startDate, endDate: lastOfMonth(startDate) } }
  const length = daysBetweenInclusive(window.startDate, window.endDate)
  return { startDate: addDays(window.startDate, -length), endDate: addDays(window.startDate, -1) }
}

/** The window right after `window` (next calendar month for a full month, else the same length). */
export function nextWindow(window: DateWindow): DateWindow {
  if (isCalendarMonth(window)) { const startDate = addMonths(window.startDate, 1); return { startDate, endDate: lastOfMonth(startDate) } }
  const length = daysBetweenInclusive(window.startDate, window.endDate)
  const startDate = addDays(window.endDate, 1)
  return { startDate, endDate: addDays(startDate, length - 1) }
}

/**
 * Whether to offer a proposal now: the period just ended, or a new one is in its first days.
 * The starter sample budget never gets one.
 */
export function shouldProposeBudget(period: BudgetPeriod | null, today: DateOnly): boolean {
  if (!period || period.isSample) return false
  if (compareDates(today, period.endDate) > 0) return true
  return compareDates(today, period.startDate) >= 0 && daysBetween(period.startDate, today) < PROPOSAL_WINDOW_DAYS
}

const roundUp = (value: number, step: number) => Math.ceil(value / step) * step
const median = (values: number[]) => { const s = [...values].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2 }

/** Spend in one category over one window, with a single huge payment capped so it is not repeated. */
function windowSpend(transactions: readonly Transaction[], window: DateWindow): { spent: number; adjusted: boolean } {
  const amounts = transactions.filter(t => t.date >= window.startDate && t.date <= window.endDate).map(t => t.amount)
  const raw = amounts.reduce((sum, a) => sum + a, 0)
  if (amounts.length < OUTLIER_MIN_TRANSACTIONS) return { spent: raw, adjusted: false }
  const cap = median(amounts) * OUTLIER_FACTOR
  const capped = amounts.reduce((sum, a) => sum + Math.min(a, cap), 0)
  return { spent: Math.round(capped), adjusted: capped < raw }
}

export function recommendBudget(snapshot: BudgetSnapshot, today: DateOnly, options: RecommendationOptions = {}): BudgetProposal | null {
  const period = snapshot.period
  if (!period || period.isSample) return null
  const o = { ...DEFAULTS, ...options }
  const current: DateWindow = { startDate: period.startDate, endDate: period.endDate }
  const ended = compareDates(today, period.endDate) > 0
  // Learn from the cycle that just finished; apply to the next one (or to the new cycle already underway).
  const basis = ended ? current : previousWindow(current)
  const target = ended ? nextWindow(current) : current

  const byCategory = new Map<CategoryId, Transaction[]>()
  let earliest: DateOnly | null = null
  for (const t of snapshot.transactions) {
    const list = byCategory.get(t.categoryId); if (list) list.push(t); else byCategory.set(t.categoryId, [t])
    if (!earliest || t.date < earliest) earliest = t.date
  }
  // A window counts only if tracking had begun by its first week, so a half-observed month does not drag suggestions down.
  const windows: DateWindow[] = [basis]
  for (let i = 1; i < o.weights.length; i++) windows.push(previousWindow(windows[i - 1]!))
  const observed = windows.map(w => earliest !== null && compareDates(earliest, addDays(w.startDate, 7)) <= 0)
  if (!observed[0]) return { basis, target, rollsForward: ended, items: [], totalCurrent: 0, totalSuggested: 0, unallocated: 0, overTotal: 0, windowsUsed: 0 }

  // Scheduled money for the target cycle comes from the existing occurrence engine (rules + subscriptions).
  const committed = new Map<CategoryId, number>()
  for (const occurrence of generateOccurrences({ ...snapshot, period: { ...period, ...target } })) committed.set(occurrence.categoryId, (committed.get(occurrence.categoryId) ?? 0) + occurrence.amount)

  const items: RecommendationItem[] = snapshot.categories.map((category: Category) => {
    const transactions = byCategory.get(category.id) ?? []
    const latest = windowSpend(transactions, basis)
    const make = (suggested: number, reason: RecommendationReason, extra: Partial<RecommendationItem> = {}, windowCount = 1): RecommendationItem =>
      ({ categoryId: category.id, current: category.allocation, suggested, delta: suggested - category.allocation, reason, evidence: { spent: latest.spent, allocation: category.allocation, windows: windowCount }, outlierAdjusted: false, capped: false, scaled: false, ...extra })

    if (category.bucket === 'PLANNED') {
      const amount = committed.get(category.id)
      return amount === undefined ? make(category.allocation, 'NO_DATA') : make(amount, amount === category.allocation ? 'UNCHANGED' : 'COMMITTED')
    }

    let weighted = 0, weightSum = 0, used = 0, adjusted = latest.adjusted
    windows.forEach((w, i) => {
      if (!observed[i]) return
      const { spent, adjusted: a } = i === 0 ? latest : windowSpend(transactions, w)
      if (i > 0 && a) adjusted = true
      weighted += spent * o.weights[i]!; weightSum += o.weights[i]!; used++
    })
    if (transactions.length === 0 || !weightSum) return make(category.allocation, 'NO_DATA', {}, used)
    let suggested = roundUp(weighted / weightSum * (1 + o.buffer), o.step)
    if (Math.abs(suggested - category.allocation) <= category.allocation * o.deadBand) return make(category.allocation, 'UNCHANGED', { outlierAdjusted: adjusted }, used)
    let capped = false
    if (category.allocation > 0) {
      const high = roundUp(category.allocation * (1 + o.maxChange), o.step), low = Math.floor(category.allocation * (1 - o.maxChange) / o.step) * o.step
      if (suggested > high) { suggested = high; capped = true } else if (suggested < low) { suggested = low; capped = true }
    }
    return make(suggested, suggested > category.allocation ? 'OVERSPENT' : 'UNDERUSED', { outlierAdjusted: adjusted, capped }, used)
  })

  // Fit the plan to the total: commitments are protected, flexible suggestions shrink in proportion.
  const cap = Math.max(0, period.totalAmount - o.reserveFloor)
  const sum = () => items.reduce((total, item) => total + item.suggested, 0)
  if (sum() > cap) {
    const fixed = items.filter(i => snapshot.categories.find(c => c.id === i.categoryId)!.bucket === 'PLANNED').reduce((t, i) => t + i.suggested, 0)
    const flexible = items.filter(i => snapshot.categories.find(c => c.id === i.categoryId)!.bucket === 'FLEXIBLE')
    const flexibleTotal = flexible.reduce((t, i) => t + i.suggested, 0)
    const room = Math.max(0, cap - fixed)
    if (flexibleTotal > 0) for (const item of flexible) {
      const scaled = Math.floor(item.suggested * room / flexibleTotal / o.step) * o.step
      if (scaled !== item.suggested) { item.suggested = scaled; item.delta = scaled - item.current; item.scaled = true; if (item.reason === 'UNCHANGED' || item.reason === 'NO_DATA') item.reason = 'UNDERUSED' }
    }
  }
  const totalSuggested = sum()
  return {
    basis, target, rollsForward: ended, items,
    totalCurrent: items.reduce((t, i) => t + i.current, 0),
    totalSuggested,
    unallocated: Math.max(0, cap - totalSuggested),
    overTotal: Math.max(0, totalSuggested - cap),
    windowsUsed: observed.filter(Boolean).length,
  }
}
