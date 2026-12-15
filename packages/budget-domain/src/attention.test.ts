import { describe, expect, it } from 'vitest'
import { calculateOverview, createSampleSnapshot, collectAttention, type BudgetSnapshot, type DateOnly, type PlannedExpense, type TokenObservation, type Transaction } from './index.js'

const TODAY = '2026-12-10'

function snap(over: { planned?: PlannedExpense[]; transactions?: Transaction[]; subscriptions?: BudgetSnapshot['subscriptions'] } = {}): BudgetSnapshot {
  return {
    period: { id: 'p', totalAmount: 6_000_000, reserveAmount: 0, flexibleAllocation: 0, plannedAllocation: 6_000_000, startDate: '2026-12-01', endDate: '2026-12-31' },
    categories: [
      { id: 'home', name: 'Home', mode: 'SCHEDULED', bucket: 'PLANNED', allocation: 5_000_000, color: 'x' },
      { id: 'subscriptions', name: 'Subscriptions', mode: 'SCHEDULED', bucket: 'PLANNED', allocation: 1_000_000, color: 'y' },
    ],
    plannedExpenses: over.planned ?? [], transactions: over.transactions ?? [], subscriptions: over.subscriptions ?? [],
  }
}
const rent = (dueDate: string, amount = 1_500_000): PlannedExpense => ({ id: 'rent', name: 'Rent', categoryId: 'home', amount, dueDate, cadence: null })
const run = (s: BudgetSnapshot, o = {}) => collectAttention(calculateOverview(s, TODAY), o)

const netflix = (extra: Record<string, unknown> = {}): NonNullable<BudgetSnapshot['subscriptions']>[number] => ({
  id: 'netflix', name: 'Netflix', providerId: 'netflix', plan: 'Std', notes: '', status: 'ACTIVE', reminderDays: 3,
  segments: [{ id: 's1', categoryId: 'subscriptions', dueDate: '2026-12-12', cadence: 'MONTHLY', grossAmountIdr: 120_000, myShareIdr: 120_000 }],
  ...extra,
})

function obs(rows: Array<[string, number]>): TokenObservation[] {
  return rows.map(([date, kwh], i) => ({ id: `o${i}`, date, sequence: 0, remainingMilliKwh: kwh * 1000, refillMilliKwh: null, refillCostIdr: null, refillSource: 'none' as const }))
}

describe('collectAttention commitments', () => {
  it('flags overdue commitments as urgent', () => {
    const [item] = run(snap({ planned: [rent('2026-12-05')] }))
    expect(item).toMatchObject({ kind: 'commitment', level: 'urgent', title: 'Rent is overdue', detail: 'Rp 1.500.000 still to pay', amount: 1_500_000, href: '/commitments', dueDate: '2026-12-05' })
    expect(item!.id).toBe('commitment:rent:2026-12-05:overdue')
  })
  it('flags due today as urgent', () => {
    expect(run(snap({ planned: [rent(TODAY)] }))[0]).toMatchObject({ level: 'urgent', title: 'Rent is due today' })
  })
  it('flags tomorrow and later within lead window as soon', () => {
    expect(run(snap({ planned: [rent('2026-12-11')] }))[0]).toMatchObject({ level: 'soon', title: 'Rent is due tomorrow' })
    expect(run(snap({ planned: [rent('2026-12-13')] }))[0]).toMatchObject({ level: 'soon', title: 'Rent is due in 3 days' })
  })
  it('excludes commitments outside the lead window and respects leadDays', () => {
    expect(run(snap({ planned: [rent('2026-12-14')] }))).toEqual([])
    expect(run(snap({ planned: [rent('2026-12-14')] }), { leadDays: 4 })).toHaveLength(1)
  })
  it('excludes paid commitments', () => {
    const paid: Transaction = { id: 't', description: 'rent', categoryId: 'home', amount: 1_500_000, date: TODAY, plannedExpenseId: 'rent', plannedOccurrenceDate: '2026-12-11' }
    expect(run(snap({ planned: [rent('2026-12-11')], transactions: [paid] }))).toEqual([])
  })
  it('shows only the outstanding part of a partly paid commitment', () => {
    const part: Transaction = { id: 't', description: 'rent', categoryId: 'home', amount: 500_000, date: '2026-12-01', plannedExpenseId: 'rent', plannedOccurrenceDate: '2026-12-11' }
    expect(run(snap({ planned: [rent('2026-12-11')], transactions: [part] }))[0]).toMatchObject({ amount: 1_000_000, detail: 'Rp 1.000.000 still to pay' })
  })
})

describe('collectAttention subscriptions', () => {
  it('reminds about renewals once and not as a commitment', () => {
    const items = run(snap({ subscriptions: [netflix()] }))
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: 'subscription', level: 'soon', title: 'Netflix renews in 2 days', amount: 120_000, href: '/subscriptions' })
  })
  it('is urgent when renewing today', () => {
    const sub = netflix({ segments: [{ id: 's1', categoryId: 'subscriptions', dueDate: TODAY, cadence: 'MONTHLY', grossAmountIdr: 120_000, myShareIdr: 120_000 }] })
    expect(run(snap({ subscriptions: [sub] }))[0]).toMatchObject({ level: 'urgent', title: 'Netflix renews today' })
  })
  it('respects reminderDays', () => {
    expect(run(snap({ subscriptions: [netflix({ reminderDays: 1 })] }))).toEqual([])
  })
  it('reports unpaid past renewals as overdue', () => {
    const sub = netflix({ segments: [{ id: 's1', categoryId: 'subscriptions', dueDate: '2026-12-05', cadence: 'MONTHLY', grossAmountIdr: 120_000, myShareIdr: 120_000 }] })
    const items = run(snap({ subscriptions: [sub] }))
    expect(items.find(i => i.title === 'Netflix payment is overdue')).toMatchObject({ level: 'urgent', kind: 'subscription' })
  })
  it('reports trial ending', () => {
    const sub = netflix({ trialEndDate: '2026-12-11', segments: [{ id: 's1', categoryId: 'subscriptions', dueDate: '2026-12-11', cadence: 'MONTHLY', grossAmountIdr: 120_000, myShareIdr: 120_000 }] })
    expect(run(snap({ subscriptions: [sub] })).find(i => i.kind === 'trial')).toMatchObject({ kind: 'trial', level: 'soon', title: 'Netflix trial ends tomorrow', href: '/subscriptions' })
  })
})

describe('collectAttention electricity', () => {
  it('warns when a forecast depletion is near', () => {
    const items = run(snap(), { electricityObservations: obs([['2026-12-06', 100], ['2026-12-10', 60]]) })
    // 10 kWh/day, 60 kWh left: 6 days -> beyond default warn window
    expect(items).toEqual([])
    const soon = run(snap(), { electricityObservations: obs([['2026-12-06', 100], ['2026-12-10', 60]]), electricityWarnDays: 6 })
    expect(soon[0]).toMatchObject({ kind: 'electricity', level: 'soon', href: '/electricity' })
    expect(soon[0]!.id).toBe(`electricity:soon:${TODAY}`)
    const urgent = run(snap(), { electricityObservations: obs([['2026-12-06', 100], ['2026-12-10', 10]]) })
    expect(urgent[0]).toMatchObject({ kind: 'electricity', level: 'urgent' })
  })
  it('reports an empty token as urgent', () => {
    const items = run(snap(), { electricityObservations: obs([['2026-12-06', 100], ['2026-12-10', 0]]) })
    expect(items[0]).toMatchObject({ level: 'urgent', title: 'PLN token is empty', id: `electricity:empty:${TODAY}` })
  })
  it('skips insufficient data and omitted observations', () => {
    expect(run(snap(), { electricityObservations: obs([['2026-12-10', 5]]) })).toEqual([])
    expect(run(snap(), { electricityObservations: [] })).toEqual([])
    expect(run(snap())).toEqual([])
  })
})

describe('collectAttention log-spending', () => {
  const log = (s: BudgetSnapshot, o = {}) => run(s, { remindLogSpending: true, ...o })
  it('is off by default', () => expect(run(snap())).toEqual([]))
  it('adds one info item when nothing was logged today', () => {
    expect(log(snap())).toEqual([{ id: `log-spending:${TODAY}`, kind: 'log-spending', level: 'info', title: "Log today's spending", detail: 'Nothing recorded yet today', dueDate: null, amount: null, href: '/activity' }])
  })
  it('skips on a no-spend day', () => expect(log(snap(), { noSpendDays: [TODAY] })).toEqual([]))
  it('skips when something was already logged today', () => {
    expect(log(snap({ transactions: [{ id: 't', description: 'x', categoryId: 'home', amount: 1, date: TODAY }] }))).toEqual([])
  })
})

describe('collectAttention ordering and robustness', () => {
  it('sorts by level, then due date, then title', () => {
    const s = snap({
      planned: [rent('2026-12-12'), { id: 'a', name: 'Alpha', categoryId: 'home', amount: 10_000, dueDate: '2026-12-12', cadence: null }, { id: 'o', name: 'Old bill', categoryId: 'home', amount: 10_000, dueDate: '2026-12-02', cadence: null }],
      subscriptions: [netflix()],
    })
    const titles = run(s, { remindLogSpending: true }).map(i => i.title)
    expect(titles).toEqual(['Old bill is overdue', 'Alpha is due in 2 days', 'Netflix renews in 2 days', 'Rent is due in 2 days', "Log today's spending"])
  })
  it('handles an empty snapshot without a period', () => {
    const empty: BudgetSnapshot = { period: null, categories: [], plannedExpenses: [], transactions: [] }
    expect(run(empty)).toEqual([])
    expect(run(empty, { remindLogSpending: true })).toHaveLength(1)
  })
  it('does not mutate its inputs', () => {
    const overview = calculateOverview(snap({ planned: [rent('2026-12-05')], subscriptions: [netflix()] }), TODAY)
    const before = JSON.stringify(overview)
    collectAttention(overview, { remindLogSpending: true })
    expect(JSON.stringify(overview)).toBe(before)
  })
})

describe('collectAttention sample budget', () => {
  it('skips commitments and subscriptions on a sample budget', () => {
    for (const day of ['2026-12-01', '2026-12-03', '2026-12-10', '2026-12-20']) {
      const sample = createSampleSnapshot(day)
      expect(sample.period?.isSample).toBe(true)
      expect(collectAttention(calculateOverview(sample, day), { leadDays: 31 })).toEqual([])
    }
    // The same rows on a real budget do produce reminders.
    const real = createSampleSnapshot('2026-12-10')
    real.period = { ...real.period!, isSample: false }
    expect(collectAttention(calculateOverview(real, '2026-12-10')).length).toBeGreaterThan(0)
  })
  it('still surfaces electricity and log-spending on a sample budget', () => {
    const sample = { ...createSampleSnapshot(TODAY), transactions: [] }
    const items = collectAttention(calculateOverview(sample, TODAY), { electricityObservations: obs([['2026-12-06', 100], ['2026-12-10', 10]]), remindLogSpending: true })
    expect(items.map(i => i.kind)).toEqual(['electricity', 'log-spending'])
  })
})

describe('budget-review attention', () => {
  it('nudges once a cycle has ended and spending suggests a change, and not for the sample budget', async () => {
    const { createSampleSnapshot } = await import('./sample.js')
    const { calculateOverview } = await import('./engine.js')
    const sample = createSampleSnapshot('2026-11-10' as DateOnly)
    const category = sample.categories.find(c => c.bucket === 'FLEXIBLE')!
    const base = { ...sample, period: { ...sample.period!, isSample: false, startDate: '2026-11-01' as DateOnly, endDate: '2026-11-30' as DateOnly }, plannedExpenses: [], subscriptions: [], transactions: [{ id: 'a', description: 'x', categoryId: category.id, amount: category.allocation * 2, date: '2026-11-03' as DateOnly }] }
    const items = collectAttention(calculateOverview(base, '2026-12-01' as DateOnly))
    expect(items.find(i => i.kind === 'budget-review')).toMatchObject({ href: '/budget', level: 'info' })
    const asSample = collectAttention(calculateOverview({ ...base, period: { ...base.period, isSample: true } }, '2026-12-01' as DateOnly))
    expect(asSample.some(i => i.kind === 'budget-review')).toBe(false)
  })
})
