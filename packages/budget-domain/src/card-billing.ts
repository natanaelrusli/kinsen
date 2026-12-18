import type { LiabilityAccount, LiabilityEntry } from './assets.js'
import { deriveLiabilityBalance } from './assets.js'
import { compareDates } from './date-only.js'
import { daysInMonth, formatDateOnly, parseDateOnly } from './date.js'
import type { DateOnly } from './model.js'

/** A credit card whose bill date is configured, so its charges can be placed on a bill. */
export type BillingCard = LiabilityAccount & { type: 'CREDIT_CARD'; statementDay: number; dueDay: number }

export interface CardBillingCycle {
  /** The day the statement closes; charges up to and including it appear on this bill. */
  statementDate: DateOnly
  /** The day the bill has to be paid. */
  dueDate: DateOnly
}

export interface CardBillingSummary {
  /** Everything owed on the card as of today. */
  balance: number
  /** The next statement closing today or later. */
  nextStatementDate: DateOnly
  /** The next payment deadline today or later. */
  nextDueDate: DateOnly
  /** Part of the balance already billed by statements whose deadline falls on or before the period end. Cash has to cover it by then. */
  billedByPeriodEnd: number
}

export function isValidBillDay(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 31
}

export function hasBillingCycle(liability: LiabilityAccount): liability is BillingCard {
  return liability.type === 'CREDIT_CARD' && isValidBillDay(liability.statementDay) && isValidBillDay(liability.dueDay)
}

const monthIndex = (date: DateOnly): number => { const { year, month } = parseDateOnly(date); return year * 12 + month - 1 }
/** The given day of a month, or the last day when the month is shorter. */
const dayOfMonth = (index: number, day: number): DateOnly => {
  const year = Math.floor(index / 12), month = index % 12 + 1
  return formatDateOnly(year, month, Math.min(day, daysInMonth(year, month)))
}

/** The statement closing in the given month and the deadline that follows it: the due day in the same month when it comes after the statement day, otherwise the next month. */
export function billingCycle(card: Pick<BillingCard, 'statementDay' | 'dueDay'>, index: number): CardBillingCycle {
  const statementDate = dayOfMonth(index, card.statementDay)
  let dueDate = dayOfMonth(index, card.dueDay)
  if (compareDates(dueDate, statementDate) <= 0) dueDate = dayOfMonth(index + 1, card.dueDay)
  return { statementDate, dueDate }
}

export function cardBillingSummary(card: BillingCard, entries: readonly LiabilityEntry[], today: DateOnly, periodEnd: DateOnly): CardBillingSummary {
  const own = entries.filter((entry) => entry.liabilityId === card.id)
  const balance = deriveLiabilityBalance(own, today)
  const start = monthIndex(today)

  let nextStatementDate = billingCycle(card, start - 1).statementDate
  for (let index = start - 1; compareDates(nextStatementDate, today) < 0; index++) nextStatementDate = billingCycle(card, index + 1).statementDate
  let nextDueDate = billingCycle(card, start - 2).dueDate
  for (let index = start - 2; compareDates(nextDueDate, today) < 0; index++) nextDueDate = billingCycle(card, index + 1).dueDate

  // The newest statement whose deadline lands inside the period. Charges after it are billed too late to need cash now.
  let last = billingCycle(card, monthIndex(periodEnd) + 1)
  while (compareDates(last.dueDate, periodEnd) > 0) last = billingCycle(card, monthIndex(last.statementDate) - 1)
  const unbilled = own
    .filter((entry) => (entry.kind === 'CHARGE' || entry.kind === 'INTEREST_OR_FEE') && compareDates(entry.date, last.statementDate) > 0 && compareDates(entry.date, today) <= 0)
    .reduce((sum, entry) => sum + entry.amountMinor, 0)
  const billedByPeriodEnd = Math.min(Math.max(0, balance), Math.max(0, balance - unbilled))
  return { balance, nextStatementDate, nextDueDate, billedByPeriodEnd }
}
