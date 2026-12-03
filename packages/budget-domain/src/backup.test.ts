import { describe, expect, it } from 'vitest'
import { BACKUP_VERSION, serverBudgetProblem, createBackup, createSampleSnapshot, parseBackup, summarizeBackup, validateAssetData, type AssetData, type BudgetSnapshot, type Subscription, type TokenObservation } from './index.js'

const today = '2026-12-03'
const NOW = new Date('2026-12-03T10:00:00.000Z')

const assets: AssetData = {
  assets: [
    { id: 'bank', name: 'Daily account', type: 'BANK_ACCOUNT', institution: 'BCA', purpose: 'DAILY_CASH', nativeCurrency: 'IDR', balanceMode: 'LEDGER', createdAt: '2024-01-01' },
    { id: 'fund', name: 'Index fund', type: 'MUTUAL_FUND', institution: 'Bibit', purpose: 'INVESTMENT', nativeCurrency: 'IDR', balanceMode: 'VALUATION', createdAt: '2024-01-01' },
  ],
  assetEntries: [
    { id: 'bank-open', assetId: 'bank', date: '2024-01-01', kind: 'OPENING_BALANCE', amountMinor: 1_000 },
    { id: 'deposit', assetId: 'bank', date: '2024-01-10', kind: 'CREDIT', amountMinor: 150 },
  ],
  valuations: [
    { id: 'fund-open', assetId: 'fund', asOfDate: '2024-01-01', nativeAmountMinor: 300, nativeCurrency: 'IDR', exchangeRate: '1', rateDate: '2024-01-01', valueIdr: 300, source: 'MANUAL', recordedAt: 1 },
  ],
  liabilities: [], liabilityEntries: [],
}

const electricity: TokenObservation[] = [
  { id: 'e1', date: '2026-11-01', sequence: 0, remainingMilliKwh: 50_000, refillMilliKwh: null, refillCostIdr: null, refillSource: 'none' },
  { id: 'e2', date: '2026-11-10', sequence: 0, remainingMilliKwh: 40_000, refillMilliKwh: null, refillCostIdr: null, refillSource: 'none' },
]

const subscription: Subscription = {
  id: 'netflix', name: 'Netflix', providerId: 'netflix', plan: 'Standard', notes: '', status: 'ACTIVE', reminderDays: 3,
  segments: [{ id: 'initial', categoryId: 'subscriptions', dueDate: '2026-12-15', cadence: 'MONTHLY', grossAmountIdr: 120_000, myShareIdr: 120_000 }],
}

function parts(overrides: Record<string, unknown> = {}) {
  const budget: BudgetSnapshot = createSampleSnapshot(today)
  return { budget, assets, electricity, subscriptions: [subscription], preferences: { theme: 'dark', nested: { a: 1 } }, ...overrides } as Parameters<typeof createBackup>[0]
}
function doc(mutate: (o: Record<string, any>) => void = () => {}): string {
  const o = JSON.parse(JSON.stringify(createBackup(parts(), NOW)))
  mutate(o)
  return JSON.stringify(o)
}
function err(text: string): string {
  const r = parseBackup(text, today)
  if (r.ok) throw new Error('expected failure')
  return r.error
}

describe('createBackup', () => {
  it('round trips real data', () => {
    const r = parseBackup(JSON.stringify(createBackup(parts(), NOW)), today)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.backup.exportedAt).toBe(NOW.toISOString())
      expect(r.backup.version).toBe(BACKUP_VERSION)
      expect(r.warnings).toEqual([])
    }
  })
  it('does not mutate inputs and strips subscriptions from budget', () => {
    const budget: BudgetSnapshot = { ...createSampleSnapshot(today), subscriptions: [subscription] }
    const prefs = { a: { b: 1 } }
    const before = JSON.stringify([budget, assets, electricity, [subscription], prefs])
    const backup = createBackup({ budget, assets, electricity, subscriptions: [subscription], preferences: prefs }, NOW)
    expect(JSON.stringify([budget, assets, electricity, [subscription], prefs])).toBe(before)
    expect('subscriptions' in backup.budget).toBe(false)
    expect(backup.subscriptions).toEqual([subscription])
    expect(backup.subscriptions[0]).not.toBe(subscription)
    expect(backup.assets).not.toBe(assets)
    expect(backup.preferences).not.toBe(prefs)
    expect(budget.subscriptions).toHaveLength(1)
  })
  it('summarizes counts', () => {
    const s = summarizeBackup(createBackup(parts(), NOW))
    expect(s).toMatchObject({
      transactions: 2, categories: 5, plannedExpenses: 3, assets: 2, liabilities: 0, assetEntries: 2,
      electricityReadings: 2, subscriptions: 1, periodStart: '2026-12-01', periodEnd: '2026-12-31', isSampleBudget: true, exportedAt: NOW.toISOString(),
    })
  })
  it('summarizes an empty budget', () => {
    const s = summarizeBackup(createBackup(parts({ budget: { period: null, categories: [], plannedExpenses: [], transactions: [] }, subscriptions: [] }), NOW))
    expect(s).toMatchObject({ periodStart: null, periodEnd: null, isSampleBudget: false })
  })
})

describe('parseBackup rejections', () => {
  it('rejects bad JSON, non-objects and wrong format', () => {
    expect(err('{nope')).toMatch(/not valid JSON/)
    expect(err('[]')).toMatch(/not a Kinsen backup/)
    expect(err('null')).toMatch(/not a Kinsen backup/)
    expect(err(doc(o => { o.format = 'other' }))).toMatch(/not a Kinsen backup/)
  })
  it('rejects bad and newer versions', () => {
    expect(err(doc(o => { o.version = BACKUP_VERSION + 1 }))).toBe('This backup was made by a newer version of Kinsen. Update the app and try again.')
    expect(err(doc(o => { delete o.version }))).toMatch(/version/)
    expect(err(doc(o => { o.version = 1.5 }))).toMatch(/version/)
    expect(err(doc(o => { o.version = '1' }))).toMatch(/version/)
    expect(err(doc(o => { o.version = 0 }))).toMatch(/version/)
  })
  it('rejects oversize input', () => {
    expect(err('x'.repeat(20 * 1024 * 1024 + 1))).toMatch(/too large/)
  })
  it('rejects missing sections and wrong containers', () => {
    for (const key of ['budget', 'assets', 'electricity', 'subscriptions', 'preferences']) {
      expect(err(doc(o => { delete o[key] }))).toMatch(/missing/)
    }
    expect(err(doc(o => { o.electricity = {} }))).toMatch(/missing/)
    expect(err(doc(o => { o.subscriptions = 'x' }))).toMatch(/missing/)
    expect(err(doc(o => { o.preferences = [] }))).toMatch(/missing/)
    expect(err(doc(o => { o.budget = [] }))).toMatch(/missing/)
    expect(err(doc(o => { o.budget.transactions = {} }))).toMatch(/budget.*transactions/)
    expect(err(doc(o => { delete o.assets.valuations }))).toMatch(/assets.*valuations/)
  })
  it('rejects duplicate ids in every collection', () => {
    const dup = (path: (o: Record<string, any>) => any[]) => doc(o => { const list = path(o); list.push(JSON.parse(JSON.stringify(list[0]))) })
    for (const text of [
      dup(o => o.budget.transactions), dup(o => o.budget.categories), dup(o => o.budget.plannedExpenses),
      dup(o => o.assets.assets), dup(o => o.assets.assetEntries), dup(o => o.assets.valuations),
      dup(o => o.electricity), dup(o => o.subscriptions),
    ]) expect(err(text)).toMatch(/duplicate id/)
    const withLiab = (key: 'liabilities' | 'liabilityEntries') => doc(o => {
      o.assets.liabilities = [{ id: 'l', name: 'Card', type: 'CREDIT_CARD', createdAt: '2024-01-01' }]
      o.assets.liabilityEntries = [{ id: 'le' }]
      o.assets[key].push(JSON.parse(JSON.stringify(o.assets[key][0])))
    })
    expect(err(withLiab('liabilities'))).toMatch(/duplicate id/)
    expect(err(withLiab('liabilityEntries'))).toMatch(/duplicate id/)
  })
  it('rejects invalid budget, assets and subscriptions', () => {
    expect(err(doc(o => { o.budget.transactions[0].categoryId = 'ghost' }))).toMatch(/^The budget in this backup is invalid: .*category/)
    expect(err(doc(o => { o.assets.assetEntries[0].assetId = 'ghost' }))).toMatch(/^The assets in this backup are invalid/)
    expect(() => validateAssetData({ ...assets, assetEntries: [{ ...assets.assetEntries[0]!, assetId: 'ghost' }] })).toThrow()
    expect(err(doc(o => { o.subscriptions[0].segments = 'x' }))).toMatch(/subscriptions/)
    expect(err(doc(o => { o.subscriptions[0].segments[0].categoryId = 'ghost' }))).toMatch(/^The budget in this backup is invalid/)
    expect(err(doc(o => { o.subscriptions = [null] }))).toMatch(/subscriptions/)
  })
  it('never throws on hostile shapes', () => {
    expect(err(doc(o => { o.budget.categories = [null] }))).toBeTruthy()
    expect(err(doc(o => { o.budget.transactions = [5] }))).toBeTruthy()
  })
})

describe('parseBackup electricity', () => {
  it('fails on validation errors', () => {
    expect(err(doc(o => { o.electricity[0].remainingMilliKwh = -5 }))).toMatch(/^The electricity readings in this backup are invalid/)
  })
  it('downgrades future-dated readings to a warning', () => {
    const r = parseBackup(doc(o => { o.electricity[1].date = '2027-01-01' }), today)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.warnings.some(w => /future/.test(w))).toBe(true)
      expect(r.backup.electricity).toHaveLength(2)
    }
  })
  it('surfaces validator warnings', () => {
    const r = parseBackup(doc(o => { o.electricity[1].refillSource = 'unknown'; o.electricity[1].refillMilliKwh = null }), today)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.warnings.some(w => w.startsWith('Electricity:'))).toBe(true)
  })
})

describe('parseBackup sanitizing', () => {
  it('strips prototype-pollution keys from preferences recursively', () => {
    const text = doc(() => {}).replace('"preferences":{', '"preferences":{"__proto__":{"polluted":true},"constructor":{"x":1},"deep":{"prototype":1,"ok":2,"arr":[{"__proto__":{"y":1},"k":1}]},')
    const r = parseBackup(text, today)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.backup.preferences).toEqual({ theme: 'dark', nested: { a: 1 }, deep: { ok: 2, arr: [{ k: 1 }] } })
      expect(Object.keys(r.backup.preferences)).not.toContain('__proto__')
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    }
  })
  it('ignores unknown extra keys', () => {
    const r = parseBackup(doc(o => { o.future = { a: 1 }; o.budget.extra = 1; o.assets.extra = 2 }), today)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect('future' in r.backup).toBe(false)
      expect('extra' in r.backup.budget).toBe(false)
      expect('extra' in r.backup.assets).toBe(false)
    }
  })
})

describe('parseBackup electricity rows', () => {
  it('copies only known keys per reading', () => {
    const r = parseBackup(doc(o => { o.electricity[0].junk = 'x'; o.electricity[0].__proto__x = 1 }), today)
    expect(r.ok).toBe(true)
    if (r.ok) expect(Object.keys(r.backup.electricity[0]!).sort()).toEqual(['date', 'id', 'refillCostIdr', 'refillMilliKwh', 'refillSource', 'remainingMilliKwh', 'sequence'])
  })
})

describe('server view of the budget', () => {
  it('rejects what the server would reject, with an actionable message', () => {
    const cases: Array<[string, (o: Record<string, any>) => void, RegExp]> = [
      ['long category name', o => { o.budget.categories[0].name = 'x'.repeat(41) }, /name.*1 to 40/],
      ['non-hex color', o => { o.budget.categories[0].color = 'green' }, /color/],
      ['long description', o => { o.budget.transactions[0].description = 'y'.repeat(101) }, /description.*1 to 100/],
      ['unknown key on category', o => { o.budget.categories[0].paidFromAssetId = 'a' }, /unsupported field "paidFromAssetId"/],
      ['unknown key on transaction', o => { o.budget.transactions[0].paidFromAssetId = 'a' }, /unsupported field "paidFromAssetId"/],
      ['bad icon', o => { o.budget.categories[0].icon = 'Bad Icon' }, /icon/],
    ]
    for (const [name, mutate, message] of cases) expect(err(doc(mutate)), name).toMatch(message)
  })

  it('refuses subscription-linked transactions clearly', () => {
    const text = doc(o => {
      const t = o.budget.transactions[0]
      t.plannedExpenseId = 'subscription:netflix:initial'; t.plannedOccurrenceDate = '2026-12-15'
    })
    expect(err(text)).toMatch(/linked to subscription payments, which the server cannot store yet/)
  })

  it('accepts the sample budget', () => {
    expect(serverBudgetProblem(createSampleSnapshot(today))).toBeNull()
  })
})
