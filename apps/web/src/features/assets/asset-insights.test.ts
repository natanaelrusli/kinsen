import { describe, expect, it } from 'vitest'
import type { AssetAccount, AssetData, AssetValuation } from '@kinsen/budget-domain'
import { calculateFinancialPosition, deriveAssetValues } from '@kinsen/budget-domain'
import { averageMonthlySpending, buildAssetInsights } from './asset-insights'

const today = '2026-11-30'

const account = (id: string, type: AssetAccount['type'], balanceMode: AssetAccount['balanceMode'], purpose: AssetAccount['purpose'], createdAt = '2026-08-01'): AssetAccount => ({ id, name: id, type, institution: 'Bank', purpose, nativeCurrency: 'IDR', balanceMode, createdAt })
const valuation = (id: string, assetId: string, asOfDate: string, valueIdr: number): AssetValuation => ({ id, assetId, asOfDate, nativeAmountMinor: valueIdr, nativeCurrency: 'IDR', exchangeRate: '1', rateDate: asOfDate, valueIdr, source: 'MANUAL', recordedAt: 1 })

function build(data: AssetData, monthlySpending: number | null = null) {
  const position = calculateFinancialPosition(data, today)
  const values = deriveAssetValues(data, today)
  return buildAssetInsights({ data, position, values, today, monthlySpending })
}

const base: AssetData = {
  assets: [account('cash', 'BANK_ACCOUNT', 'LEDGER', 'PROTECTED_SAVINGS'), account('fund', 'MUTUAL_FUND', 'VALUATION', 'INVESTMENT')],
  assetEntries: [{ id: 'o', assetId: 'cash', date: '2026-08-01', kind: 'OPENING_BALANCE', amountMinor: 30_000_000 }],
  valuations: [valuation('v1', 'fund', '2026-08-01', 10_000_000), valuation('v2', 'fund', '2026-10-01', 10_000_000)],
  liabilities: [],
  liabilityEntries: [],
}

describe('buildAssetInsights', () => {
  it('returns nothing without assets', () => {
    expect(build({ assets: [], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] })).toEqual([])
  })

  it('flags stale manual estimates and the share that is invested', () => {
    const insights = build(base)
    expect(insights.find((item) => item.id === 'stale')?.tone).toBe('watch')
    expect(insights.find((item) => item.id === 'invested')?.title).toBe('25% is invested')
  })

  it('warns when one holding is half or more of the assets', () => {
    const concentration = build(base).find((item) => item.id === 'concentration')
    expect(concentration?.tone).toBe('watch')
    expect(concentration?.title).toContain('75%')
  })

  it('computes the cash runway from spending and rates short cushions as a watch-out', () => {
    expect(build(base, 5_000_000).find((item) => item.id === 'runway')?.tone).toBe('good')
    expect(build(base, 20_000_000).find((item) => item.id === 'runway')?.tone).toBe('watch')
    expect(build(base, null).find((item) => item.id === 'runway')).toBeUndefined()
  })

  it('reports the 30-day change including money the user added', () => {
    const data: AssetData = { ...base, assetEntries: [...base.assetEntries, { id: 'c', assetId: 'cash', date: '2026-11-20', kind: 'CREDIT', amountMinor: 2_000_000 }] }
    const change = build(data).find((item) => item.id === 'change-30d')
    expect(change?.tone).toBe('good')
    expect(change?.detail).toContain('2.000.000')
  })

  it('shows liabilities against assets', () => {
    const data: AssetData = {
      ...base,
      liabilities: [{ id: 'cc', name: 'Card', type: 'CREDIT_CARD', institution: 'Bank', nativeCurrency: 'IDR', createdAt: '2026-08-01' }],
      liabilityEntries: [{ id: 'l', liabilityId: 'cc', date: '2026-09-01', kind: 'OPENING_BALANCE', amountMinor: 4_000_000 }],
    }
    expect(build(data).find((item) => item.id === 'debt')?.title).toBe('Liabilities are 10% of your assets')
  })
})

describe('averageMonthlySpending', () => {
  it('needs at least two weeks of activity', () => {
    expect(averageMonthlySpending([{ date: '2026-11-28', amount: 100_000 }], today)).toBeNull()
    expect(averageMonthlySpending([], today)).toBeNull()
  })

  it('scales spending over the observed span to 30 days', () => {
    const result = averageMonthlySpending([{ date: '2026-11-01', amount: 1_500_000 }, { date: '2026-11-30', amount: 1_500_000 }], today)
    expect(result).toBe(3_000_000)
  })
})
