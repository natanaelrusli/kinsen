import type { AssetData } from './assets.js'
import { calculateFinancialPosition, isLiabilityActiveOn } from './assets.js'
import { cardBillingSummary, hasBillingCycle } from './card-billing.js'
import { compareDates, daysBetween } from './date-only.js'
import type { BudgetOverview, DateOnly } from './model.js'

/** A daily-cash balance not updated within this many days is too stale to cap the plan. */
export const CASH_CAP_MAX_AGE_DAYS = 7

export interface SafeToSpendResult {
  /** The number to show: the plan, lowered to what daily-use cash can cover when needed. */
  amount: number
  /** The budget-only number (identical to overview.safeToSpendToday). */
  plan: number
  /** Per-day amount daily-use cash can cover after unpaid commitments; null when the cap does not apply. */
  cashCap: number | null
  /** True when the cash cap is lower than the plan and is what `amount` shows. */
  limitedByCash: boolean
  dailyUseCash: number
  /** Date of the newest record on a daily-use account, or null when there are none. */
  cashAsOf: DateOnly | null
  /** Daily-use accounts exist but were last updated too long ago to trust. */
  cashStale: boolean
  /** Credit card bills that fall due before the period ends. Cash has to cover them, so they come off before the cap is worked out. */
  cardBills: number
}

/**
 * Safe to spend = min(plan, daily-use cash after unpaid commitments and credit card bills due this period / days left).
 * A card charge never leaves cash on the day it is made; it leaves when the bill is paid, so only the part billed by period end counts.
 * The plan stays the source of truth; cash only overrides it when the plan is impossible.
 * No cap is applied without daily-use accounts or when their balance is stale.
 */
export function calculateSafeToSpend(overview: BudgetOverview, assets: AssetData): SafeToSpendResult {
  const plan = overview.safeToSpendToday
  const today = overview.today
  const dailyIds = new Set(assets.assets.filter((a) => a.purpose === 'DAILY_CASH' && !a.archivedAt && compareDates(a.createdAt, today) <= 0).map((a) => a.id))
  const periodEnd = overview.snapshot.period?.endDate
  const cardBills = !periodEnd ? 0 : assets.liabilities
    .filter((card) => hasBillingCycle(card) && isLiabilityActiveOn(card, today))
    .reduce((sum, card) => sum + (hasBillingCycle(card) ? cardBillingSummary(card, assets.liabilityEntries, today, periodEnd).billedByPeriodEnd : 0), 0)
  const none = { amount: plan, plan, cashCap: null, limitedByCash: false, dailyUseCash: 0, cashAsOf: null, cashStale: false, cardBills }
  if (!dailyIds.size || !overview.snapshot.period || overview.remainingDays <= 0) return none

  let cashAsOf: DateOnly | null = null
  const consider = (date: DateOnly) => { if (compareDates(date, today) <= 0 && (!cashAsOf || compareDates(date, cashAsOf) > 0)) cashAsOf = date }
  for (const e of assets.assetEntries) if (dailyIds.has(e.assetId)) consider(e.date)
  for (const v of assets.valuations) if (dailyIds.has(v.assetId)) consider(v.asOfDate)
  const dailyUseCash = calculateFinancialPosition(assets, today).dailyUseCash
  if (!cashAsOf) return { ...none, dailyUseCash }
  if (daysBetween(cashAsOf, today) > CASH_CAP_MAX_AGE_DAYS) return { ...none, dailyUseCash, cashAsOf, cashStale: true }

  const cashCap = Math.max(0, Math.floor((dailyUseCash - overview.outstandingCommitments - cardBills) / overview.remainingDays))
  const limitedByCash = cashCap < plan
  return { amount: limitedByCash ? cashCap : plan, plan, cashCap, limitedByCash, dailyUseCash, cashAsOf, cashStale: false, cardBills }
}
