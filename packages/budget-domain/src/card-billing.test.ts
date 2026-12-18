import { describe, expect, it } from 'vitest'
import type { AssetData, LiabilityAccount, LiabilityEntry } from './assets.js'
import { validateLiabilityAccount } from './assets.js'
import { billingCycle, cardBillingSummary, hasBillingCycle, type BillingCard } from './card-billing.js'
import { calculateSafeToSpend } from './cash-cap.js'
import { calculateOverview } from './engine.js'
import { createSampleSnapshot } from './sample.js'
import type { BudgetSnapshot, DateOnly } from './model.js'

const card = (statementDay = 25, dueDay = 10): BillingCard => ({ id: 'c1', name: 'Visa', type: 'CREDIT_CARD', institution: 'BCA', nativeCurrency: 'IDR', createdAt: '2026-01-01', statementDay, dueDay })
const entry = (kind: LiabilityEntry['kind'], date: DateOnly, amountMinor: number): LiabilityEntry => ({ id: `${kind}-${date}-${amountMinor}`, liabilityId: 'c1', date, kind, amountMinor })

describe('billingCycle', () => {
  it('puts the due day in the next month when it is not after the statement day', () => {
    expect(billingCycle(card(25, 10), 2026 * 12 + 10)).toEqual({ statementDate: '2026-11-25', dueDate: '2026-12-10' })
  })
  it('keeps the due day in the same month when it is later', () => {
    expect(billingCycle(card(5, 25), 2026 * 12 + 11)).toEqual({ statementDate: '2026-12-05', dueDate: '2026-12-25' })
  })
  it('uses the last day of short months', () => {
    expect(billingCycle(card(31, 31), 2027 * 12 + 1)).toEqual({ statementDate: '2027-02-28', dueDate: '2027-03-31' })
  })
})

describe('cardBillingSummary', () => {
  // Statement on the 25th, due on the 10th of the following month.
  it('counts only charges the statement has already closed over when the due date is inside the period', () => {
    const entries = [entry('CHARGE', '2026-11-20', 300_000), entry('CHARGE', '2026-11-26', 200_000), entry('CHARGE', '2026-12-05', 100_000)]
    const s = cardBillingSummary(card(), entries, '2026-12-10', '2026-12-31')
    // 25 Dec statement is billed 10 Jan, outside the period, so the Nov 25 statement (due 10 Dec) is the last one that matters.
    expect(s.balance).toBe(600_000)
    expect(s.billedByPeriodEnd).toBe(300_000)
    expect(s.nextStatementDate).toBe('2026-12-25')
    expect(s.nextDueDate).toBe('2026-12-10')
  })
  it('includes everything billed once the period reaches a later due date', () => {
    const entries = [entry('CHARGE', '2026-12-20', 400_000)]
    expect(cardBillingSummary(card(), entries, '2026-12-21', '2027-01-31').billedByPeriodEnd).toBe(400_000)
  })
  it('does not count payments twice', () => {
    const entries = [entry('CHARGE', '2026-11-20', 300_000), entry('PAYMENT', '2026-12-08', 300_000), entry('CHARGE', '2026-12-05', 100_000)]
    expect(cardBillingSummary(card(), entries, '2026-12-10', '2026-12-31').billedByPeriodEnd).toBe(0)
  })
  it('rolls the next dates into the following year', () => {
    const s = cardBillingSummary(card(), [], '2026-12-30', '2027-01-31')
    expect(s.nextStatementDate).toBe('2027-01-25')
    expect(s.nextDueDate).toBe('2027-01-10')
  })
})

describe('validateLiabilityAccount bill dates', () => {
  const base: LiabilityAccount = { ...card() }
  it('accepts a configured card and a legacy card without bill days', () => {
    expect(() => validateLiabilityAccount(base)).not.toThrow()
    const { statementDay: _s, dueDay: _d, ...legacy } = base
    expect(() => validateLiabilityAccount(legacy)).not.toThrow()
    expect(hasBillingCycle(legacy)).toBe(false)
  })
  it('rejects out-of-range, half-set and non-card bill days', () => {
    expect(() => validateLiabilityAccount({ ...base, statementDay: 0 })).toThrow(/1 to 31/)
    expect(() => validateLiabilityAccount({ ...base, dueDay: 32 })).toThrow(/1 to 31/)
    expect(() => validateLiabilityAccount({ ...base, dueDay: undefined })).toThrow(/both/)
    expect(() => validateLiabilityAccount({ ...base, type: 'LOAN' })).toThrow(/credit cards/)
  })
})

describe('calculateSafeToSpend with credit card bills', () => {
  const today = '2026-12-10' as DateOnly
  const s = createSampleSnapshot(today)
  const snapshot: BudgetSnapshot = { ...s, period: { ...s.period!, startDate: '2026-12-01', endDate: '2026-12-31', isSample: false }, transactions: [], plannedExpenses: [], subscriptions: [] }
  const overview = calculateOverview(snapshot, today)
  const assets = (liabilities: LiabilityAccount[], liabilityEntries: LiabilityEntry[], cash: number): AssetData => ({
    assets: [{ id: 'a1', name: 'BCA', type: 'BANK_ACCOUNT', institution: 'BCA', purpose: 'DAILY_CASH', nativeCurrency: 'IDR', balanceMode: 'LEDGER', createdAt: '2026-01-01' }],
    assetEntries: [{ id: 'e1', assetId: 'a1', date: today, kind: 'CREDIT', amountMinor: cash }],
    valuations: [], liabilities, liabilityEntries,
  })

  it('subtracts the bill that has to be paid inside the period from available cash', () => {
    const days = overview.remainingDays
    // Enough cash for exactly 100k a day once the bill is paid.
    const cash = 100_000 * days + overview.outstandingCommitments + 500_000 + 5
    const bill = [entry('CHARGE', '2026-11-20', 500_000)]
    expect(calculateSafeToSpend(overview, assets([card()], bill, cash))).toMatchObject({ cardBills: 500_000, cashCap: 100_000, limitedByCash: true })
    // Without a configured bill date the same cash looks roomier, as before this feature.
    const { statementDay: _s, dueDay: _d, ...legacy } = card()
    expect(calculateSafeToSpend(overview, assets([legacy], bill, cash)).cashCap).toBe(Math.floor((cash - overview.outstandingCommitments) / days))
  })
  it('ignores a card with no bill date, matching the old behaviour', () => {
    const { statementDay: _s, dueDay: _d, ...legacy } = card()
    const r = calculateSafeToSpend(overview, assets([legacy], [entry('CHARGE', '2026-11-20', 500_000)], 40_000_000))
    expect(r.cardBills).toBe(0)
  })
})
