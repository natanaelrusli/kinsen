import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createSampleSnapshot, serverBudgetProblem, validateSnapshot } from '@kinsen/budget-domain'
import type { BudgetSnapshot } from '@kinsen/budget-domain'
import type { DatabaseSync } from 'node:sqlite'
import { openDatabase } from '../db/database.js'
import { SqliteBudgetRepository } from '../repositories/sqlite-budget-repository.js'
import { createApiApp, type ApiAuthProvider } from '../http/app.js'
import { snapshotSchema } from '../http/schemas.js'

const auth: ApiAuthProvider = { middleware: (_q, _r, next) => next(), getUserId: () => 'user_test_default' }
const today = '2026-12-03'
let database: DatabaseSync

beforeEach(() => { database = openDatabase(':memory:') })
afterEach(() => database.close())

const clone = (budget: BudgetSnapshot) => JSON.parse(JSON.stringify(budget)) as BudgetSnapshot & Record<string, any>

/** Richer than the sample: icon, default cadence, a planned expense with an end date, a linked transaction with createdAt. */
function rich(): BudgetSnapshot & Record<string, any> {
  const budget = clone(createSampleSnapshot(today))
  budget.categories[0]!.icon = 'groceries'
  const scheduled = budget.categories.find((category) => category.mode === 'SCHEDULED')
  if (scheduled) scheduled.defaultCadence = 'MONTHLY'
  budget.transactions[0]!.createdAt = 1_700_000_000_000
  return budget
}

/** The real answer: does the API accept this upload? */
async function serverAccepts(budget: unknown): Promise<boolean> {
  const fresh = openDatabase(':memory:')
  try {
    const app = createApiApp(new SqliteBudgetRepository(fresh), auth)
    const response = await request(app).post('/api/budget/import').set('x-kinsen-data-generation', '0').send(budget as object)
    return response.status === 201
  } finally { fresh.close() }
}

function schemaAndEngineAccept(budget: BudgetSnapshot): boolean {
  if (!snapshotSchema.safeParse(budget).success) return false
  try { validateSnapshot({ ...budget, subscriptions: [] }); return true } catch { return false }
}

describe('serverBudgetProblem agrees with the server', () => {
  const valid: Array<[string, () => BudgetSnapshot]> = [['sample', () => createSampleSnapshot(today)], ['rich', rich]]
  for (const [name, make] of valid) {
    it(`accepts the ${name} budget everywhere`, async () => {
      const budget = make()
      expect(serverBudgetProblem(budget)).toBeNull()
      expect(schemaAndEngineAccept(budget)).toBe(true)
      expect(await serverAccepts(budget)).toBe(true)
    })
  }

  const bad: Array<[string, (b: Record<string, any>) => void]> = [
    ['category name over 40', (b) => { b.categories[0].name = 'x'.repeat(41) }],
    ['blank category name', (b) => { b.categories[0].name = '   ' }],
    ['non-hex color', (b) => { b.categories[0].color = 'green' }],
    ['3-digit hex color', (b) => { b.categories[0].color = '#fff' }],
    ['bad icon', (b) => { b.categories[0].icon = 'Bad Icon' }],
    ['invalid default cadence', (b) => { b.categories[0].defaultCadence = 'YEARLY' }],
    ['transaction description over 100', (b) => { b.transactions[0].description = 'y'.repeat(101) }],
    ['unknown key on category', (b) => { b.categories[0].paidFromAssetId = 'a' }],
    ['unknown key on transaction', (b) => { b.transactions[0].paidFromAssetId = 'a' }],
    ['unknown top-level key', (b) => { b.extra = [] }],
    ['unknown key on period', (b) => { b.period.note = 'x' }],
    ['null optional icon', (b) => { b.categories[0].icon = null }],
    ['negative amount', (b) => { b.transactions[0].amount = -1 }],
    ['fractional amount', (b) => { b.transactions[0].amount = 1.5 }],
    ['invalid date', (b) => { b.transactions[0].date = '2026-02-30' }],
    ['unknown category on transaction', (b) => { b.transactions[0].categoryId = 'ghost' }],
    ['subscription-linked transaction', (b) => { b.transactions[0].plannedExpenseId = 'subscription:netflix:initial'; b.transactions[0].plannedOccurrenceDate = '2026-12-15' }],
    ['non-object transaction', (b) => { b.transactions[0] = 'nope' }],
  ]
  for (const [name, mutate] of bad) {
    it(`rejects: ${name}`, async () => {
      const budget = rich()
      mutate(budget)
      expect(serverBudgetProblem(budget), 'serverBudgetProblem').not.toBeNull()
      expect(schemaAndEngineAccept(budget), 'schema + engine').toBe(false)
      expect(await serverAccepts(budget), 'real endpoint').toBe(false)
    })
  }

  it('rejects planned expenses the schema rejects', async () => {
    const budget = rich()
    const expense = { id: 'p1', name: 'x'.repeat(81), categoryId: budget.categories.find((c) => c.mode === 'SCHEDULED')?.id ?? budget.categories[0]!.id, amount: 100, dueDate: '2026-12-20', cadence: null }
    for (const mutate of [{ name: 'x'.repeat(81) }, { cadence: 'YEARLY' }, { cadence: undefined }, { amount: 0 }, { subscriptionId: 'netflix' }]) {
      const candidate = { ...budget, plannedExpenses: [{ ...expense, ...mutate }] } as BudgetSnapshot
      expect(serverBudgetProblem(candidate), JSON.stringify(mutate)).not.toBeNull()
      expect(snapshotSchema.safeParse(JSON.parse(JSON.stringify(candidate))).success, JSON.stringify(mutate)).toBe(false)
    }
  })
})
