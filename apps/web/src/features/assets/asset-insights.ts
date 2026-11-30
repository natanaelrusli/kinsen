import type { AssetData, DateOnly, FinancialPosition } from '@kinsen/budget-domain'
import { calculateAssetPeriodComparison, compareDates, daysSince } from '@kinsen/budget-domain'
import { addDays } from '@kinsen/budget-domain/date-only'
import { formatIdr } from '../../shared/format/money'

export type InsightTone = 'good' | 'watch' | 'info'

export type AssetInsight = {
  id: string
  tone: InsightTone
  title: string
  detail: string
}

export const STALE_VALUATION_DAYS = 30

type InsightInput = {
  data: AssetData
  position: FinancialPosition
  values: ReadonlyMap<string, number>
  today: DateOnly
  /** Average spending over a 30-day span from the budget, or null when there is not enough history. */
  monthlySpending: number | null
}

const percent = (part: number, whole: number) => Math.round(part / whole * 100)

/** Plain-language observations about the current asset position. Descriptive only, never advice on returns. */
export function buildAssetInsights({ data, position, values, today, monthlySpending }: InsightInput): AssetInsight[] {
  const insights: AssetInsight[] = []
  const total = position.totalAssets
  if (total <= 0) return insights

  const comparison = calculateAssetPeriodComparison(data, addDays(today, -29), today)
  if (comparison.startValue > 0 && comparison.change !== 0) {
    const up = comparison.change > 0
    const pct = comparison.changePercent !== null ? ` (${up ? '+' : ''}${comparison.changePercent.toFixed(1)}%)` : ''
    const deposits = comparison.contributions > 0 ? ` ${formatIdr(comparison.contributions)} of money you added is included.` : ''
    insights.push({
      id: 'change-30d',
      tone: up ? 'good' : 'watch',
      title: `${up ? 'Up' : 'Down'} ${formatIdr(Math.abs(comparison.change))}${pct} in 30 days`,
      detail: `Total assets moved from ${formatIdr(comparison.startValue)} to ${formatIdr(comparison.endValue)}.${deposits}`,
    })
  }

  const active = data.assets.filter((asset) => !asset.archivedAt)
  const largest = active.map((asset) => ({ asset, value: values.get(asset.id) ?? 0 })).sort((left, right) => right.value - left.value)[0]
  if (largest && largest.value > 0 && active.length > 1) {
    const share = percent(largest.value, total)
    insights.push(share >= 50
      ? { id: 'concentration', tone: 'watch', title: `${largest.asset.name} is ${share}% of your assets`, detail: 'A large share sits in one holding, so a swing in its value moves your whole total.' }
      : { id: 'concentration', tone: 'info', title: `Largest holding: ${largest.asset.name}`, detail: `${share}% of your assets, spread across ${active.length} holdings.` })
  }

  const liquid = position.dailyUseCash + position.protectedSavings
  if (monthlySpending && monthlySpending > 0 && liquid > 0) {
    const months = liquid / monthlySpending
    const label = months >= 10 ? Math.round(months).toString() : months.toFixed(1)
    insights.push({
      id: 'runway',
      tone: months < 3 ? 'watch' : months >= 6 ? 'good' : 'info',
      title: `Cash and protected savings cover about ${label} months`,
      detail: `Based on roughly ${formatIdr(Math.round(monthlySpending))} of spending a month. Three to six months is a common cushion.`,
    })
  }

  if (position.investmentValue > 0) {
    insights.push({ id: 'invested', tone: 'info', title: `${percent(position.investmentValue, total)}% is invested`, detail: `${formatIdr(position.investmentValue)} sits in investments; the rest is cash, savings and other holdings.` })
  }

  if (position.totalLiabilities > 0) {
    const ratio = percent(position.totalLiabilities, total)
    insights.push({
      id: 'debt',
      tone: ratio >= 50 ? 'watch' : 'info',
      title: `Liabilities are ${ratio}% of your assets`,
      detail: `You owe ${formatIdr(position.totalLiabilities)}; net worth is ${formatIdr(position.netWorth ?? total - position.totalLiabilities)}.`,
    })
  }

  const stale = active.filter((asset) => {
    if (asset.balanceMode !== 'VALUATION' || asset.goldPricing) return false
    const dates = data.valuations.filter((valuation) => valuation.assetId === asset.id && compareDates(valuation.asOfDate, today) <= 0).map((valuation) => valuation.asOfDate)
    if (!dates.length) return false
    const latest = dates.reduce((best, date) => (compareDates(date, best) > 0 ? date : best))
    return daysSince(today, latest) > STALE_VALUATION_DAYS
  })
  if (stale.length) {
    const names = stale.slice(0, 3).map((asset) => asset.name).join(', ')
    insights.push({ id: 'stale', tone: 'watch', title: `${stale.length} manual ${stale.length === 1 ? 'estimate is' : 'estimates are'} out of date`, detail: `${names}${stale.length > 3 ? ' and more' : ''} ${stale.length === 1 ? 'has' : 'have'} not been updated in over ${STALE_VALUATION_DAYS} days. Update ${stale.length === 1 ? 'it' : 'them'} so totals stay honest.` })
  }
  return insights
}

/** Average spend per 30 days over the trailing 90 days, or null with under two weeks of activity. */
export function averageMonthlySpending(transactions: ReadonlyArray<{ date: DateOnly; amount: number }>, today: DateOnly): number | null {
  const start = addDays(today, -89)
  const recent = transactions.filter((transaction) => compareDates(transaction.date, start) >= 0 && compareDates(transaction.date, today) <= 0)
  if (!recent.length) return null
  const first = recent.reduce((best, transaction) => (compareDates(transaction.date, best) < 0 ? transaction.date : best), recent[0]!.date)
  const spanDays = Math.min(90, daysSince(today, first) + 1)
  if (spanDays < 14) return null
  return recent.reduce((sum, transaction) => sum + transaction.amount, 0) / spanDays * 30
}
