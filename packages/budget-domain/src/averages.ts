import { addDays, compareDates, weekday } from './date-only.js'
import type { BudgetSnapshot, DateOnly } from './model.js'

export interface DayTypeAverage {
  /** Calendar days of this type that have elapsed in the period (through `today`). */
  days: number
  /** Everything paid on these days, including payments toward commitments (bills, subscriptions). */
  spent: number
  /** Average spend per elapsed day; 0 when no day of this type has elapsed. */
  average: number
  /** The part of `spent` that paid a planned commitment (a transaction linked to a planned expense). */
  commitmentSpent: number
  /** Average per elapsed day with commitment payments left out: the everyday spending pace. */
  everydayAverage: number
}

export interface SpendingAverages {
  weekday: DayTypeAverage
  weekend: DayTypeAverage
  overall: DayTypeAverage
}

export const isWeekendDate = (date: DateOnly): boolean => { const day = weekday(date); return day === 0 || day === 6 }

const emptyAverage = (): DayTypeAverage => ({ days: 0, spent: 0, average: 0, commitmentSpent: 0, everydayAverage: 0 })
const finish = (value: DayTypeAverage): DayTypeAverage => ({
  ...value,
  average: value.days > 0 ? Math.round(value.spent / value.days) : 0,
  everydayAverage: value.days > 0 ? Math.round((value.spent - value.commitmentSpent) / value.days) : 0,
})

/**
 * Average daily spending in the current budget period, split into weekdays (Mon-Fri) and
 * weekends (Sat-Sun). Days with no spending count as zero, so the numbers reflect the real
 * daily pace instead of only the days you logged something.
 */
export function spendingAverages(snapshot: BudgetSnapshot, today: DateOnly): SpendingAverages {
  const weekdays = emptyAverage(), weekends = emptyAverage()
  const period = snapshot.period
  if (!period || compareDates(today, period.startDate) < 0) return { weekday: weekdays, weekend: weekends, overall: emptyAverage() }
  const last = compareDates(today, period.endDate) > 0 ? period.endDate : today
  const spentByDate = new Map<DateOnly, number>()
  const commitmentByDate = new Map<DateOnly, number>()
  for (const item of snapshot.transactions) {
    spentByDate.set(item.date, (spentByDate.get(item.date) ?? 0) + item.amount)
    if (item.plannedExpenseId) commitmentByDate.set(item.date, (commitmentByDate.get(item.date) ?? 0) + item.amount)
  }
  for (let date = period.startDate; date <= last; date = addDays(date, 1)) {
    const bucket = isWeekendDate(date) ? weekends : weekdays
    bucket.days += 1
    bucket.spent += spentByDate.get(date) ?? 0
    bucket.commitmentSpent += commitmentByDate.get(date) ?? 0
  }
  return {
    weekday: finish(weekdays),
    weekend: finish(weekends),
    overall: finish({ ...emptyAverage(), days: weekdays.days + weekends.days, spent: weekdays.spent + weekends.spent, commitmentSpent: weekdays.commitmentSpent + weekends.commitmentSpent }),
  }
}
