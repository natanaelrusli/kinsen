import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Express } from 'express'
import { createSampleSnapshot } from '@kinsen/budget-domain'
import type { BudgetSnapshot } from '@kinsen/budget-domain'
import { migrateDatabase, openDatabase, unclaimedUserId } from '../db/database.js'
import { createApiApp, type ApiAuthProvider } from '../http/app.js'
import { parseAllowedUserIds } from '../http/allowed-users.js'
import { SqliteBudgetRepository } from '../repositories/sqlite-budget-repository.js'

const auth: ApiAuthProvider = { middleware: (_q, _r, next) => next(), getUserId: (req) => req.get('x-test-user') ?? null }
const emptySnapshot: BudgetSnapshot = { period: null, categories: [], plannedExpenses: [], transactions: [] }
const assetsOf = (id: string) => ({ assets: [{ id }], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] })
const byId = <T extends { id: string }>(items: T[]) => [...items].sort((a, b) => a.id.localeCompare(b.id))
const sorted = (snapshot: BudgetSnapshot): BudgetSnapshot => ({
  ...snapshot, categories: byId(snapshot.categories), plannedExpenses: byId(snapshot.plannedExpenses), transactions: byId(snapshot.transactions),
})

let database: DatabaseSync
let app: Express
beforeEach(() => {
  database = openDatabase(':memory:')
  app = createApiApp(database, auth)
})
afterEach(() => database.close())

type Method = 'get' | 'put' | 'post' | 'delete'
const as = (user: string, method: Method, path: string, generation = 0) =>
  request(app)[method](path).set('x-test-user', user).set('x-kinsen-data-generation', String(generation))

/** Everything the API returns for one account. */
async function everything(user: string) {
  const paths = ['/api/budget', '/api/assets', '/api/electricity', '/api/sync/subscriptions', '/api/sync/preferences', '/api/sync/bank-email']
  const responses = []
  for (const path of paths) responses.push((await as(user, 'get', path).expect(200)).body as unknown)
  return responses
}

async function fill(user: string, name: string, date = '2024-01-02') {
  await as(user, 'post', '/api/budget/import').send(createSampleSnapshot(date)).expect(201)
  await as(user, 'put', '/api/assets').send({ baseRevision: 0, data: assetsOf(name) }).expect(200)
  await as(user, 'put', '/api/electricity').send({ baseRevision: 0, data: [{ id: name }] }).expect(200)
  await as(user, 'put', '/api/sync/subscriptions').send({ baseRevision: 0, data: [{ id: name }] }).expect(200)
  await as(user, 'put', '/api/sync/preferences').send({ baseRevision: 0, data: { name } }).expect(200)
  await as(user, 'put', '/api/sync/bank-email').send({ baseRevision: 0, data: { name } }).expect(200)
}

describe('account isolation', () => {
  it('starts every new account empty, whatever other accounts hold', async () => {
    await fill('user_a', 'a')
    const none = { revision: 0, data: null }
    expect(await everything('user_b')).toEqual([{ snapshot: emptySnapshot, dataGeneration: 0 }, none, none, none, none, none])
  })

  it('stores the same record ids for two accounts and never lets a write by one change the other', async () => {
    await fill('user_a', 'a')
    await fill('user_b', 'b')
    const before = await everything('user_a')
    const sample = createSampleSnapshot('2024-01-02')
    const transaction = sample.transactions[0]!

    await as('user_b', 'put', `/api/transactions/${transaction.id}`).send({ ...transaction, description: 'Changed by B' }).expect(200)
    await as('user_b', 'put', '/api/planned-expenses/rent').send({ ...sample.plannedExpenses.find((item) => item.id === 'rent')!, name: 'Rent of B' }).expect(200)
    await as('user_b', 'put', '/api/budget').send({ period: sample.period, categories: sample.categories.map((item) => ({ ...item, name: `B ${item.name}`.slice(0, 40) })) }).expect(200)
    await as('user_b', 'put', '/api/assets').send({ baseRevision: 1, data: assetsOf('b2') }).expect(200)
    await as('user_b', 'put', '/api/electricity').send({ baseRevision: 1, data: [] }).expect(200)
    await as('user_b', 'put', '/api/sync/preferences').send({ baseRevision: 1, data: {} }).expect(200)
    await as('user_b', 'delete', '/api/planned-expenses/rent').expect(204)
    await as('user_b', 'delete', `/api/transactions/${transaction.id}`).expect(204)
    await as('user_b', 'put', '/api/budget/snapshot').send(createSampleSnapshot('2025-03-04')).expect(200)
    expect(await everything('user_a')).toEqual(before)
  })

  it('resets only the calling account and keeps the other account writable at its own generation', async () => {
    await fill('user_a', 'a')
    await fill('user_b', 'b')
    const before = await everything('user_a')

    expect((await as('user_b', 'delete', '/api/account/data').expect(200)).body).toEqual({ dataGeneration: 1 })
    expect((await as('user_b', 'delete', '/api/account/data', 1).expect(200)).body).toEqual({ dataGeneration: 2 })
    expect((await as('user_b', 'get', '/api/budget')).body).toEqual({ snapshot: emptySnapshot, dataGeneration: 2 })
    expect(await everything('user_a')).toEqual(before)
    await as('user_a', 'delete', '/api/planned-expenses/rent', 0).expect(204)
    await as('user_b', 'delete', '/api/planned-expenses/rent', 0).expect(409)
  })
})

describe('migration from the single-owner schema', () => {
  const tables = ['budget_period', 'categories', 'planned_expenses', 'transactions', 'asset_snapshot', 'electricity_snapshot', 'sync_document', 'app_owner']

  /** A database as the last single-owner release left it, including a linked payment and nullable columns. */
  function versionNine(owner: string | null): DatabaseSync {
    const old = new DatabaseSync(':memory:')
    old.exec('PRAGMA foreign_keys = ON')
    migrateDatabase(old, 9)
    old.exec(`
      INSERT INTO budget_period VALUES (1, 'p', 300, 50, 100, 150, '2026-12-01', '2026-12-31', 0, '[{"id":"c1","date":"2026-12-02","change":50,"reserveAfter":50,"reason":"AUTO_LEFTOVER"}]');
      INSERT INTO categories (id, name, mode, bucket, allocation, color, default_cadence, icon) VALUES ('food', 'Food', 'DAILY', 'FLEXIBLE', 100, '#112233', NULL, 'groceries'), ('home', 'Home', 'SCHEDULED', 'PLANNED', 150, '#445566', 'MONTHLY', NULL);
      INSERT INTO planned_expenses VALUES ('rent', 'Rent', 'home', 150, '2026-12-01', 'MONTHLY', '2027-12-01');
      INSERT INTO transactions (id, description, category_id, amount, date, planned_expense_id, planned_occurrence_date, created_at) VALUES ('t1', 'Lunch', 'food', 10, '2026-12-02', NULL, NULL, 1700000000000), ('t2', 'Rent', 'home', 150, '2026-12-01', 'rent', '2026-12-01', NULL);
      INSERT INTO asset_snapshot VALUES (1, 7, '{"assets":[]}');
      INSERT INTO electricity_snapshot VALUES (1, 3, '[]');
      INSERT INTO sync_document VALUES ('preferences', 4, '{"themeColor":"ocean"}');
    `)
    if (owner) old.prepare('INSERT INTO app_owner VALUES (1, ?, 5)').run(owner)
    return old
  }

  const expected: BudgetSnapshot = {
    period: { id: 'p', totalAmount: 300, reserveAmount: 50, flexibleAllocation: 100, plannedAllocation: 150, startDate: '2026-12-01', endDate: '2026-12-31', reserveLog: [{ id: 'c1', date: '2026-12-02', change: 50, reserveAfter: 50, reason: 'AUTO_LEFTOVER' }] },
    categories: [
      { id: 'food', name: 'Food', mode: 'DAILY', bucket: 'FLEXIBLE', allocation: 100, color: '#112233', icon: 'groceries' },
      { id: 'home', name: 'Home', mode: 'SCHEDULED', bucket: 'PLANNED', allocation: 150, color: '#445566', defaultCadence: 'MONTHLY' },
    ],
    plannedExpenses: [{ id: 'rent', name: 'Rent', categoryId: 'home', amount: 150, dueDate: '2026-12-01', cadence: 'MONTHLY', endDate: '2027-12-01' }],
    transactions: [
      { id: 't1', description: 'Lunch', categoryId: 'food', amount: 10, date: '2026-12-02', createdAt: 1_700_000_000_000 },
      { id: 't2', description: 'Rent', categoryId: 'home', amount: 150, date: '2026-12-01', plannedExpenseId: 'rent', plannedOccurrenceDate: '2026-12-01' },
    ],
  }

  it('gives everything, with its revisions and generation, to the existing owner and nothing to anyone else', () => {
    const old = versionNine('user_owner')
    migrateDatabase(old)
    migrateDatabase(old)
    const owner = new SqliteBudgetRepository(old, 'user_owner')
    expect(owner.getSnapshot()).toEqual(expected)
    expect(owner.getDataGeneration()).toBe(5)
    expect(owner.getAssetSnapshot()).toEqual({ revision: 7, data: { assets: [] } })
    expect(owner.getElectricitySnapshot()).toEqual({ revision: 3, data: [] })
    expect(owner.getSyncDocument('preferences')).toEqual({ revision: 4, data: { themeColor: 'ocean' } })
    expect(new SqliteBudgetRepository(old, 'user_new').getSnapshot()).toEqual(emptySnapshot)
    expect(old.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(old.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%_v9' OR name = 'app_owner'").all()).toEqual([])
    old.close()
  })

  it('keeps ownerless data out of reach until it is transferred', () => {
    const old = versionNine(null)
    migrateDatabase(old)
    const first = new SqliteBudgetRepository(old, 'user_first')
    expect(first.getSnapshot()).toEqual(emptySnapshot)
    new SqliteBudgetRepository(old, unclaimedUserId).moveDataTo(first)
    expect(first.getSnapshot()).toEqual(expected)
    old.close()
  })

  it('migrates an empty database and rolls back completely when a step fails', () => {
    const empty = new DatabaseSync(':memory:')
    migrateDatabase(empty, 9)
    migrateDatabase(empty)
    expect(new SqliteBudgetRepository(empty, 'user_a').getSnapshot()).toEqual(emptySnapshot)
    empty.close()

    const blocked = versionNine('user_owner')
    blocked.exec('CREATE TABLE account_generation (x)')
    expect(() => migrateDatabase(blocked)).toThrow()
    const names = (blocked.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name)
    expect(names).toEqual(expect.arrayContaining(tables))
    expect(blocked.prepare('SELECT COUNT(*) AS n FROM transactions').get()).toEqual({ n: 2 })
    blocked.close()
  })

  it('still upgrades a version-one database', () => {
    const oldest = new DatabaseSync(':memory:')
    migrateDatabase(oldest, 1)
    oldest.exec("INSERT INTO budget_period VALUES (1, 'p', 0, 0, 0, 0, '2026-12-01', '2026-12-31', 0)")
    migrateDatabase(oldest)
    expect(new SqliteBudgetRepository(oldest, unclaimedUserId).getSnapshot().period?.id).toBe('p')
    oldest.close()
  })
})

describe('backup before a migration', () => {
  let directory: string
  beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'kinsen-backup-')) })
  afterEach(() => rmSync(directory, { recursive: true, force: true }))
  const createV9 = (file: string) => {
    const old = new DatabaseSync(file)
    migrateDatabase(old, 9)
    old.exec("INSERT INTO app_owner (singleton, user_id) VALUES (1, 'user_a')")
    old.close()
  }

  it('copies an older database once, privately, with its old schema and data', () => {
    const file = join(directory, 'kinsen.sqlite')
    createV9(file)
    openDatabase(file).close()
    openDatabase(file).close()
    const backups = readdirSync(join(directory, 'backups'))
    expect(backups).toHaveLength(1)
    const path = join(directory, 'backups', backups[0]!)
    expect(statSync(path).mode & 0o777).toBe(0o600)
    const copy = new DatabaseSync(path)
    expect(copy.prepare('SELECT MAX(version) AS version FROM schema_migrations').get()).toEqual({ version: 9 })
    expect(copy.prepare('SELECT user_id FROM app_owner').get()).toEqual({ user_id: 'user_a' })
    copy.close()
  })

  it('makes no copy for a new database', () => {
    openDatabase(join(directory, 'kinsen.sqlite')).close()
    expect(existsSync(join(directory, 'backups'))).toBe(false)
  })

  it('leaves the database unchanged when the copy cannot be made', () => {
    const file = join(directory, 'kinsen.sqlite')
    createV9(file)
    writeFileSync(join(directory, 'backups'), 'not a directory')
    expect(() => openDatabase(file)).toThrow()
    const untouched = new DatabaseSync(file)
    expect(untouched.prepare('SELECT MAX(version) AS version FROM schema_migrations').get()).toEqual({ version: 9 })
    untouched.close()
  })
})

describe('limiting who may use the server', () => {
  it('refuses accounts that are not listed on every route and stores nothing for them', async () => {
    app = createApiApp(database, auth, undefined, undefined, undefined, parseAllowedUserIds('user_a, user_b'))
    await as('user_a', 'get', '/api/budget').expect(200)
    for (const path of ['/api/budget', '/api/assets', '/api/gold-prices?source=x']) {
      expect((await as('user_c', 'get', path).expect(403)).body.error.code).toBe('ACCOUNT_NOT_ALLOWED')
    }
    await as('user_c', 'put', '/api/assets').send({ baseRevision: 0, data: assetsOf('c') }).expect(403)
    expect(database.prepare("SELECT COUNT(*) AS count FROM asset_snapshot WHERE user_id = 'user_c'").get()).toEqual({ count: 0 })
    await request(app).get('/api/budget').expect(401)
  })

  it('allows everyone when unset and rejects a malformed list', () => {
    expect(parseAllowedUserIds(undefined)).toBeNull()
    expect(parseAllowedUserIds(' ')).toBeNull()
    for (const value of ['user_a,', ',', 'someone@example.com']) expect(() => parseAllowedUserIds(value)).toThrow('ALLOWED_USER_IDS')
  })
})

describe('transferring an account', () => {
  const repo = (user: string) => new SqliteBudgetRepository(database, user)

  it('moves all data, empties the source and moves both generations on', async () => {
    await fill('user_old', 'old')
    const [, ...documents] = await everything('user_old') as { revision: number; data: unknown }[]
    repo('user_old').moveDataTo(repo('user_new'))

    const [budget, ...moved] = await everything('user_new') as [{ snapshot: BudgetSnapshot; dataGeneration: number }, ...{ revision: number; data: unknown }[]]
    expect(budget).toEqual({ snapshot: sorted(createSampleSnapshot('2024-01-02')), dataGeneration: 1 })
    expect(moved.map((item) => item.data)).toEqual(documents.map((item) => item.data))
    const [oldBudget, ...left] = await everything('user_old') as [unknown, ...{ revision: number; data: unknown }[]]
    expect(oldBudget).toEqual({ snapshot: emptySnapshot, dataGeneration: 1 })
    expect(left.every((item) => item.data === null && item.revision === 2)).toBe(true)
  })

  it('refuses to overwrite a target with data unless told to, and leaves third accounts alone', async () => {
    await fill('user_old', 'old')
    await fill('user_new', 'new', '2025-03-04')
    await fill('user_third', 'third')
    const third = await everything('user_third')
    expect(() => repo('user_old').moveDataTo(repo('user_new'))).toThrow(/already has data/)
    expect(() => repo('user_old').moveDataTo(repo('user_old'))).toThrow(/same/)
    expect(() => repo('user_nobody').moveDataTo(repo('user_new'), { replace: true })).toThrow(/no data/)
    expect(repo('user_new').getAssetSnapshot().data).toEqual(assetsOf('new'))

    repo('user_old').moveDataTo(repo('user_new'), { replace: true })
    expect(repo('user_new').getSnapshot()).toEqual(sorted(createSampleSnapshot('2024-01-02')))
    expect(repo('user_new').getAssetSnapshot()).toEqual({ revision: 2, data: assetsOf('old') })
    expect(await everything('user_third')).toEqual(third)
  })
})
