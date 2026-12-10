import { describe, expect, it } from 'vitest'
import type { AssetAccount, AssetData, AssetEntry } from './assets.js'
import { calculateSafeToSpend } from './cash-cap.js'
import { calculateOverview } from './engine.js'
import { createSampleSnapshot } from './sample.js'
import type { BudgetSnapshot, DateOnly } from './model.js'

const today = '2026-12-10' as DateOnly
const snapshot = (): BudgetSnapshot => {
  const s = createSampleSnapshot(today)
  return { ...s, period: { ...s.period!, startDate: '2026-12-01' as DateOnly, endDate: '2026-12-31' as DateOnly, isSample: false }, transactions: [], plannedExpenses: [], subscriptions: [] }
}
const account = (purpose: AssetAccount['purpose'] = 'DAILY_CASH'): AssetAccount => ({ id: 'a1', name: 'BCA', type: 'BANK_ACCOUNT', institution: 'BCA', purpose, nativeCurrency: 'IDR', balanceMode: 'LEDGER', createdAt: '2026-01-01' as DateOnly })
const credit = (amountMinor: number, date: DateOnly): AssetEntry => ({ id: `e-${date}`, assetId: 'a1', date, kind: 'CREDIT', amountMinor } as AssetEntry)
const data = (assets: AssetAccount[], entries: AssetEntry[]): AssetData => ({ assets, assetEntries: entries, valuations: [], liabilities: [], liabilityEntries: [] })

describe('calculateSafeToSpend', () => {
  const overview = calculateOverview(snapshot(), today)

  it('keeps the plan when there are no daily-use accounts', () => {
    const r = calculateSafeToSpend(overview, data([account('PROTECTED_SAVINGS')], [credit(100, today)]))
    expect(r).toMatchObject({ amount: overview.safeToSpendToday, cashCap: null, limitedByCash: false })
  })

  it('keeps the plan when cash covers it', () => {
    const r = calculateSafeToSpend(overview, data([account()], [credit(90_000_000, today)]))
    expect(r.amount).toBe(overview.safeToSpendToday)
    expect(r.limitedByCash).toBe(false)
  })

  it('lowers the number to what cash can cover', () => {
    const cash = 100_000 * overview.remainingDays + overview.outstandingCommitments + 5
    const r = calculateSafeToSpend(overview, data([account()], [credit(cash, today)]))
    expect(overview.safeToSpendToday).toBeGreaterThan(100_000)
    expect(r.cashCap).toBe(100_000)
    expect(r.amount).toBe(100_000)
    expect(r.limitedByCash).toBe(true)
    expect(r.plan).toBe(overview.safeToSpendToday)
  })

  it('never goes below zero', () => {
    const r = calculateSafeToSpend(overview, data([account()], [credit(0, today)]))
    expect(r.amount).toBe(0)
  })

  it('ignores a stale balance', () => {
    const r = calculateSafeToSpend(overview, data([account()], [credit(1_000, '2026-11-20' as DateOnly)]))
    expect(r).toMatchObject({ amount: overview.safeToSpendToday, cashStale: true, limitedByCash: false })
  })
})
