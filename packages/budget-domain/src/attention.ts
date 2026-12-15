import type { BudgetOverview, DateOnly } from './model.js'
import { addDays, compareDates, daysBetween } from './date-only.js'
import { calculateLifetimeMetrics, type TokenObservation } from './electricity.js'
import { summarizeSubscriptions } from './subscriptions.js'
import { recommendBudget, shouldProposeBudget } from './budget-recommendation.js'

export type AttentionKind = 'commitment' | 'subscription' | 'trial' | 'electricity' | 'log-spending' | 'budget-review'
export type AttentionLevel = 'urgent' | 'soon' | 'info'

export interface AttentionItem {
  /** Stable per condition AND day-of-trigger, e.g. `commitment:<occurrenceId>:overdue` or `electricity:<predictedDate>`; used to de-duplicate notifications. */
  id: string
  kind: AttentionKind
  level: AttentionLevel
  title: string
  detail: string
  dueDate: DateOnly | null
  /** Whole rupiah when relevant. */
  amount: number | null
  /** In-app route. */
  href: string
}

export interface AttentionOptions {
  /** Commitments/renewals due within this many days (inclusive of today) are surfaced. Default 3. */
  leadDays?: number
  /** PLN token observations; omit to skip the electricity check. */
  electricityObservations?: readonly TokenObservation[]
  /** Warn when estimated days to depletion <= this. Default 3. */
  electricityWarnDays?: number
  /** When true and nothing was logged today (and today is not in noSpendDays) add a gentle 'log-spending' item. The caller decides the time of day. */
  remindLogSpending?: boolean
  noSpendDays?: readonly string[]
}

function formatRupiah(amount: number): string {
  const rounded = Math.round(amount)
  const grouped = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${rounded < 0 ? '-' : ''}Rp ${grouped}`
}

/** "is overdue" / "is due today" / "is due tomorrow" / "is due in N days" (negative offset = overdue). */
function duePhrase(offsetDays: number): string {
  if (offsetDays < 0) return 'is overdue'
  if (offsetDays === 0) return 'is due today'
  if (offsetDays === 1) return 'is due tomorrow'
  return `is due in ${offsetDays} days`
}

const LEVEL_ORDER: Record<AttentionLevel, number> = { urgent: 0, soon: 1, info: 2 }

function compareItems(a: AttentionItem, b: AttentionItem): number {
  const level = LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]
  if (level) return level
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1
    if (b.dueDate === null) return -1
    const byDate = compareDates(a.dueDate, b.dueDate)
    if (byDate) return byDate
  }
  return a.title < b.title ? -1 : a.title > b.title ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** Collect things the user should be nudged about today. Pure; sorted urgent first. */
export function collectAttention(overview: BudgetOverview, options: AttentionOptions = {}): AttentionItem[] {
  const { today, snapshot } = overview
  const leadDays = Math.max(0, options.leadDays ?? 3)
  const warnDays = options.electricityWarnDays ?? 3
  const items: AttentionItem[] = []
  // The starter sample budget holds made-up bills; never nag about those.
  const isSample = snapshot.period?.isSample === true

  // Commitments (subscription occurrences are covered by the subscription reminders below).
  const horizon = addDays(today, leadDays)
  for (const o of isSample ? [] : overview.occurrences) {
    if (o.subscriptionId || o.outstandingAmount <= 0 || o.dueDate > horizon) continue
    const offset = daysBetween(today, o.dueDate)
    const overdue = offset < 0
    items.push({
      id: overdue ? `commitment:${o.id}:overdue` : `commitment:${o.id}`,
      kind: 'commitment',
      level: offset <= 0 ? 'urgent' : 'soon',
      title: `${o.name} ${duePhrase(offset)}`,
      detail: `${formatRupiah(o.outstandingAmount)} still to pay`,
      dueDate: o.dueDate,
      amount: o.outstandingAmount,
      href: '/commitments',
    })
  }

  // Subscriptions and trials.
  const subs = snapshot.subscriptions ?? []
  const names = new Map(subs.map(s => [s.id, s.name]))
  const reminders = isSample ? [] : [...summarizeSubscriptions(snapshot, today).reminders]
  // The summary only looks forward from today, so surface unpaid past renewals from the overview as OVERDUE.
  const activeIds = new Set(subs.filter(s => s.status === 'ACTIVE' && !s.deletedAt).map(s => s.id))
  const seen = new Set(reminders.map(r => r.id))
  for (const o of isSample ? [] : overview.occurrences) {
    const id = `${o.id}:overdue`
    if (!o.subscriptionId || !activeIds.has(o.subscriptionId) || o.outstandingAmount <= 0 || o.dueDate >= today || seen.has(id)) continue
    reminders.push({ id, subscriptionId: o.subscriptionId, dueDate: o.dueDate, kind: 'OVERDUE', amountIdr: o.outstandingAmount })
  }
  for (const r of reminders) {
    const name = names.get(r.subscriptionId) ?? 'Subscription'
    const offset = daysBetween(today, r.dueDate)
    if (r.kind === 'TRIAL') {
      const phrase = offset < 0 ? 'trial has ended' : offset === 0 ? 'trial ends today' : offset === 1 ? 'trial ends tomorrow' : `trial ends in ${offset} days`
      items.push({
        id: r.id, kind: 'trial', level: offset <= 0 ? 'urgent' : 'soon', title: `${name} ${phrase}`,
        detail: 'Cancel before it starts charging', dueDate: r.dueDate, amount: null, href: '/subscriptions',
      })
    } else if (r.kind === 'OVERDUE') {
      items.push({
        id: r.id, kind: 'subscription', level: 'urgent', title: `${name} payment is overdue`,
        detail: `${formatRupiah(r.amountIdr)} still to pay`, dueDate: r.dueDate, amount: r.amountIdr, href: '/subscriptions',
      })
    } else {
      items.push({
        id: r.id, kind: 'subscription', level: offset <= 0 ? 'urgent' : 'soon',
        title: `${name} renews ${offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : `in ${offset} days`}`,
        detail: `${formatRupiah(r.amountIdr)} will be charged`, dueDate: r.dueDate, amount: r.amountIdr, href: '/subscriptions',
      })
    }
  }

  // Electricity.
  if (options.electricityObservations && options.electricityObservations.length > 0) {
    const m = calculateLifetimeMetrics(options.electricityObservations, today)
    if (m.forecastStatus === 'empty') {
      items.push({
        id: `electricity:empty:${today}`, kind: 'electricity', level: 'urgent', title: 'PLN token is empty',
        detail: 'Top up your electricity token', dueDate: today, amount: null, href: '/electricity',
      })
    } else if (m.forecastStatus === 'forecast' && m.estimatedDaysToDepletion !== null && m.estimatedDaysToDepletion <= warnDays) {
      const days = m.estimatedDaysToDepletion
      const whole = Math.max(0, Math.round(days))
      items.push({
        id: `electricity:soon:${today}`, kind: 'electricity', level: days <= 1 ? 'urgent' : 'soon',
        title: whole <= 0 ? 'PLN token runs out today' : whole === 1 ? 'PLN token runs out tomorrow' : `PLN token runs out in about ${whole} days`,
        detail: 'Top up your electricity token soon', dueDate: m.predictedDepletionDate, amount: null, href: '/electricity',
      })
    }
  }

  // End-of-cycle budget review: only when the suggestion would actually change something.
  if (snapshot.period && shouldProposeBudget(snapshot.period, today)) {
    const proposal = recommendBudget(snapshot, today)
    const changed = proposal?.items.filter(i => i.delta !== 0).length ?? 0
    if (proposal && changed > 0) items.push({
      id: `budget-review:${snapshot.period.id}:${snapshot.period.startDate}`, kind: 'budget-review', level: 'info',
      title: proposal.rollsForward ? 'Your budget cycle ended' : 'Review your budget for this cycle',
      detail: `${changed} suggested ${changed === 1 ? 'change' : 'changes'} based on last month's spending`, dueDate: null, amount: null, href: '/budget',
    })
  }

  // Gentle spending log nudge.
  if (options.remindLogSpending && !snapshot.transactions.some(t => t.date === today) && !(options.noSpendDays ?? []).includes(today)) {
    items.push({
      id: `log-spending:${today}`, kind: 'log-spending', level: 'info', title: "Log today's spending",
      detail: 'Nothing recorded yet today', dueDate: null, amount: null, href: '/activity',
    })
  }

  return items.sort(compareItems)
}
