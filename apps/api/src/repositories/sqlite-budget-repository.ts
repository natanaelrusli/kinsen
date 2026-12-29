import type { BudgetPeriod, BudgetSnapshot, Category, PlannedExpense, ReserveLogEntry, Transaction } from '@kinsen/budget-domain'
import { validateSnapshot } from '@kinsen/budget-domain'
import type { DatabaseSync } from 'node:sqlite'

export class SnapshotConflictError extends Error {
  constructor() {
    super('The API already contains a different budget snapshot.')
    this.name = 'SnapshotConflictError'
  }
}

export class BudgetValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BudgetValidationError'
  }
}

type PeriodRow = {
  id: string
  total_amount: number
  reserve_amount: number
  reserve_log: string | null
  flexible_allocation: number
  planned_allocation: number
  start_date: string
  end_date: string
  is_sample: number
}

type CategoryRow = {
  id: string
  name: string
  mode: Category['mode']
  bucket: Category['bucket']
  allocation: number
  color: string
  icon: string | null
  default_cadence: Category['defaultCadence'] | null
}

type PlannedExpenseRow = {
  id: string
  name: string
  category_id: string
  amount: number
  due_date: string
  cadence: PlannedExpense['cadence']
  end_date: string | null
}

type TransactionRow = {
  id: string
  description: string
  category_id: string
  amount: number
  date: string
  planned_expense_id: string | null
  planned_occurrence_date: string | null
  created_at: number | null
}

export const syncDocumentKeys = ['subscriptions', 'preferences', 'bank-email'] as const
export type SyncDocumentKey = (typeof syncDocumentKeys)[number]
/** An account reset empties budget data, so subscriptions (which belong to it) go too; appearance and mailbox settings survive. */
const resetSyncDocumentKeys: readonly SyncDocumentKey[] = ['subscriptions']

/** One account's data. Every statement is limited to `userId`, so an instance can never read or change another account. */
export class SqliteBudgetRepository {
  constructor(private readonly database: DatabaseSync, private readonly userId: string) {
    if (!userId) throw new Error('A user id is required.')
  }

  getSnapshot(): BudgetSnapshot {
    const periodRow = this.database.prepare('SELECT * FROM budget_period WHERE user_id = ?').get(this.userId) as PeriodRow | undefined
    const categories = (this.database.prepare('SELECT * FROM categories WHERE user_id = ? ORDER BY id').all(this.userId) as CategoryRow[]).map((row): Category => ({
      id: row.id,
      name: row.name,
      mode: row.mode,
      bucket: row.bucket,
      allocation: row.allocation,
      color: row.color,
      ...(row.icon ? { icon: row.icon } : {}),
      ...(row.default_cadence ? { defaultCadence: row.default_cadence } : {}),
    }))
    const plannedExpenses = (this.database.prepare('SELECT * FROM planned_expenses WHERE user_id = ? ORDER BY id').all(this.userId) as PlannedExpenseRow[]).map((row): PlannedExpense => ({
      id: row.id,
      name: row.name,
      categoryId: row.category_id,
      amount: row.amount,
      dueDate: row.due_date,
      cadence: row.cadence,
      ...(row.end_date ? { endDate: row.end_date } : {}),
    }))
    const transactions = (this.database.prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY id').all(this.userId) as TransactionRow[]).map((row): Transaction => ({
      id: row.id,
      description: row.description,
      categoryId: row.category_id,
      amount: row.amount,
      date: row.date,
      ...(row.created_at != null ? { createdAt: row.created_at } : {}),
      ...(row.planned_expense_id && row.planned_occurrence_date
        ? { plannedExpenseId: row.planned_expense_id, plannedOccurrenceDate: row.planned_occurrence_date }
        : {}),
    }))

    const period: BudgetPeriod | null = periodRow ? {
      id: periodRow.id,
      totalAmount: periodRow.total_amount,
      reserveAmount: periodRow.reserve_amount,
      flexibleAllocation: periodRow.flexible_allocation,
      plannedAllocation: periodRow.planned_allocation,
      startDate: periodRow.start_date,
      endDate: periodRow.end_date,
      ...(periodRow.is_sample ? { isSample: true } : {}),
      ...(periodRow.reserve_log ? { reserveLog: JSON.parse(periodRow.reserve_log) as ReserveLogEntry[] } : {}),
    } : null

    return { period, categories, plannedExpenses, transactions }
  }
  getDataGeneration(): number {
    const row = this.database.prepare('SELECT data_generation FROM account_generation WHERE user_id = ?').get(this.userId) as { data_generation: number } | undefined
    return row?.data_generation ?? 0
  }

  /** The asset revision stays monotonic across resets (emptied, never deleted), so no device can mistake a new snapshot for one it already holds. */
  resetAccountData(): number {
    return this.inTransaction(() => {
      this.clearBudget()
      this.database.prepare("UPDATE asset_snapshot SET revision = revision + 1, data = 'null' WHERE user_id = ?").run(this.userId)
      this.database.prepare("UPDATE electricity_snapshot SET revision = revision + 1, data = 'null' WHERE user_id = ?").run(this.userId)
      for (const key of resetSyncDocumentKeys) {
        this.database.prepare("UPDATE sync_document SET revision = revision + 1, data = 'null' WHERE user_id = ? AND key = ?").run(this.userId, key)
      }
      this.database.prepare(`
        INSERT INTO account_generation (user_id, data_generation) VALUES (?, 1)
        ON CONFLICT(user_id) DO UPDATE SET data_generation = data_generation + 1
      `).run(this.userId)
      return this.getDataGeneration()
    })
  }


  getAssetSnapshot(): { revision: number; data: unknown | null } {
    return this.readSnapshot('asset_snapshot')
  }

  /** Returns the new revision, or null when baseRevision is stale. */
  saveAssetSnapshot(data: unknown, baseRevision: number): number | null {
    return this.writeSnapshot('asset_snapshot', data, baseRevision)
  }

  getElectricitySnapshot(): { revision: number; data: unknown | null } {
    return this.readSnapshot('electricity_snapshot')
  }

  /** Returns the new revision, or null when baseRevision is stale. */
  saveElectricitySnapshot(data: unknown, baseRevision: number): number | null {
    return this.writeSnapshot('electricity_snapshot', data, baseRevision)
  }

  /** Small per-account documents (subscriptions, preferences, ...) synced whole with an optimistic revision. */
  getSyncDocument(key: SyncDocumentKey): { revision: number; data: unknown | null } {
    const row = this.database.prepare('SELECT revision, data FROM sync_document WHERE user_id = ? AND key = ?').get(this.userId, key) as { revision: number; data: string } | undefined
    return row ? { revision: row.revision, data: JSON.parse(row.data) } : { revision: 0, data: null }
  }

  /** Returns the new revision, or null when baseRevision is stale. */
  saveSyncDocument(key: SyncDocumentKey, data: unknown, baseRevision: number): number | null {
    return this.inTransaction(() => {
      const current = this.getSyncDocument(key).revision
      if (current !== baseRevision) return null
      this.database.prepare(
        'INSERT INTO sync_document (user_id, key, revision, data) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET revision = excluded.revision, data = excluded.data',
      ).run(this.userId, key, current + 1, JSON.stringify(data))
      return current + 1
    })
  }

  // `table` is a closed union of constants, never user input.
  private readSnapshot(table: 'asset_snapshot' | 'electricity_snapshot'): { revision: number; data: unknown | null } {
    const row = this.database.prepare(`SELECT revision, data FROM ${table} WHERE user_id = ?`).get(this.userId) as { revision: number; data: string } | undefined
    return row ? { revision: row.revision, data: JSON.parse(row.data) } : { revision: 0, data: null }
  }

  private writeSnapshot(table: 'asset_snapshot' | 'electricity_snapshot', data: unknown, baseRevision: number): number | null {
    return this.inTransaction(() => {
      const current = this.readSnapshot(table).revision
      if (current !== baseRevision) return null
      this.database.prepare(
        `INSERT INTO ${table} (user_id, revision, data) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET revision = excluded.revision, data = excluded.data`,
      ).run(this.userId, current + 1, JSON.stringify(data))
      return current + 1
    })
  }

  /**
   * Moves everything this account holds to `target` (for example when a person's Clerk user id changes) and leaves this account empty.
   * Refuses when the target already holds data unless `replace` is set. Both generations and all revisions move past anything either
   * account has seen, so every signed-in device drops its old copy and downloads the new one.
   */
  moveDataTo(target: SqliteBudgetRepository, { replace = false }: { replace?: boolean } = {}): void {
    if (target.userId === this.userId) throw new Error('The source and target accounts are the same.')
    this.inTransaction(() => {
      if (!this.hasData()) throw new Error(`Account ${this.userId} has no data to transfer.`)
      if (!replace && target.hasData()) throw new Error(`Account ${target.userId} already has data. Pass --replace to delete it and continue.`)
      target.insertSnapshot(this.getSnapshot())
      this.clearBudget()
      const tables = [['asset_snapshot', ''], ['electricity_snapshot', ''], ...syncDocumentKeys.map((key) => ['sync_document', key] as const)] as const
      for (const [table, key] of tables) {
        const columns = key ? 'user_id, key, revision, data' : 'user_id, revision, data'
        const conflict = key ? 'user_id, key' : 'user_id'
        const read = (userId: string) => this.database.prepare(`SELECT revision, data FROM ${table} WHERE user_id = ?${key ? ' AND key = ?' : ''}`)
          .get(...(key ? [userId, key] : [userId])) as { revision: number; data: string } | undefined
        const source = read(this.userId)
        const current = read(target.userId)
        if (!source && !current) continue
        const revision = Math.max(source?.revision ?? 0, current?.revision ?? 0) + 1
        const write = this.database.prepare(`INSERT INTO ${table} (${columns}) VALUES (?, ${key ? '?, ' : ''}?, ?) ON CONFLICT(${conflict}) DO UPDATE SET revision = excluded.revision, data = excluded.data`)
        write.run(target.userId, ...(key ? [key] : []), revision, source?.data ?? 'null')
        write.run(this.userId, ...(key ? [key] : []), revision, 'null')
      }
      const generation = Math.max(this.getDataGeneration(), target.getDataGeneration()) + 1
      const saveGeneration = this.database.prepare('INSERT INTO account_generation (user_id, data_generation) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data_generation = excluded.data_generation')
      saveGeneration.run(this.userId, generation)
      saveGeneration.run(target.userId, generation)
    })
  }

  private hasData(): boolean {
    const documents = [this.getAssetSnapshot(), this.getElectricitySnapshot(), ...syncDocumentKeys.map((key) => this.getSyncDocument(key))]
    return this.getSnapshot().period !== null || documents.some((document) => document.data !== null)
  }

  importIfEmpty(snapshot: BudgetSnapshot): boolean {
    validateBudgetSnapshot(snapshot)
    const current = this.getSnapshot()
    if (current.period) {
      if (sameSnapshot(current, snapshot)) return false
      throw new SnapshotConflictError()
    }
    this.inTransaction(() => this.insertSnapshot(snapshot))
    return true
  }

  replaceSnapshot(snapshot: BudgetSnapshot): BudgetSnapshot {
    validateBudgetSnapshot(snapshot)
    this.inTransaction(() => this.insertSnapshot(snapshot))
    return this.getSnapshot()
  }

  saveBudget(period: BudgetPeriod, categories: Category[]): void {
    const snapshot = { ...this.getSnapshot(), period, categories }
    validateBudgetSnapshot(snapshot)
    this.inTransaction(() => {
      this.insertPeriod(period)
      const upsert = this.database.prepare(`
        INSERT INTO categories (user_id, id, name, mode, bucket, allocation, color, icon, default_cadence)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET name=excluded.name, mode=excluded.mode, bucket=excluded.bucket,
          allocation=excluded.allocation, color=excluded.color, icon=excluded.icon, default_cadence=excluded.default_cadence
      `)
      for (const category of categories) {
        upsert.run(this.userId, category.id, category.name, category.mode, category.bucket, category.allocation, category.color, category.icon ?? null, category.defaultCadence ?? null)
      }
      const ids = categories.map((category) => category.id)
      this.database.prepare(`DELETE FROM categories WHERE user_id = ? AND id NOT IN (${ids.map(() => '?').join(', ')})`).run(this.userId, ...ids)
    })
  }

  savePlannedExpense(expense: PlannedExpense): void {
    const current = this.getSnapshot()
    const plannedExpenses = [...current.plannedExpenses.filter((item) => item.id !== expense.id), expense]
    validateBudgetSnapshot({ ...current, plannedExpenses })
    this.database.prepare(`
      INSERT INTO planned_expenses (user_id, id, name, category_id, amount, due_date, cadence, end_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, id) DO UPDATE SET name=excluded.name, category_id=excluded.category_id, amount=excluded.amount,
        due_date=excluded.due_date, cadence=excluded.cadence, end_date=excluded.end_date
    `).run(this.userId, expense.id, expense.name, expense.categoryId, expense.amount, expense.dueDate, expense.cadence, expense.endDate ?? null)
  }

  deletePlannedExpense(id: string): void {
    this.inTransaction(() => {
      this.database.prepare('UPDATE transactions SET planned_expense_id = NULL, planned_occurrence_date = NULL WHERE user_id = ? AND planned_expense_id = ?').run(this.userId, id)
      this.database.prepare('DELETE FROM planned_expenses WHERE user_id = ? AND id = ?').run(this.userId, id)
    })
  }

  saveTransaction(transaction: Transaction): void {
    const current = this.getSnapshot()
    const transactions = [...current.transactions.filter((item) => item.id !== transaction.id), transaction]
    validateBudgetSnapshot({ ...current, transactions })
    this.database.prepare(`
      INSERT INTO transactions (user_id, id, description, category_id, amount, date, planned_expense_id, planned_occurrence_date, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, id) DO UPDATE SET description=excluded.description, category_id=excluded.category_id, amount=excluded.amount,
        date=excluded.date, planned_expense_id=excluded.planned_expense_id, planned_occurrence_date=excluded.planned_occurrence_date,
        created_at=excluded.created_at
    `).run(this.userId, transaction.id, transaction.description, transaction.categoryId, transaction.amount, transaction.date, transaction.plannedExpenseId ?? null, transaction.plannedOccurrenceDate ?? null, transaction.createdAt ?? null)
  }

  deleteTransaction(id: string): void {
    this.database.prepare('DELETE FROM transactions WHERE user_id = ? AND id = ?').run(this.userId, id)
  }

  private clearBudget(): void {
    // Children first: the foreign keys restrict deletes.
    for (const table of ['transactions', 'planned_expenses', 'categories', 'budget_period'] as const) {
      this.database.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(this.userId)
    }
  }

  private insertSnapshot(snapshot: BudgetSnapshot): void {
    this.clearBudget()
    if (snapshot.period) this.insertPeriod(snapshot.period)

    const insertCategory = this.database.prepare('INSERT INTO categories (user_id, id, name, mode, bucket, allocation, color, icon, default_cadence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    for (const category of snapshot.categories) {
      insertCategory.run(this.userId, category.id, category.name, category.mode, category.bucket, category.allocation, category.color, category.icon ?? null, category.defaultCadence ?? null)
    }
    const insertPlannedExpense = this.database.prepare('INSERT INTO planned_expenses (user_id, id, name, category_id, amount, due_date, cadence, end_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    for (const expense of snapshot.plannedExpenses) {
      insertPlannedExpense.run(this.userId, expense.id, expense.name, expense.categoryId, expense.amount, expense.dueDate, expense.cadence, expense.endDate ?? null)
    }
    const insertTransaction = this.database.prepare('INSERT INTO transactions (user_id, id, description, category_id, amount, date, planned_expense_id, planned_occurrence_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    for (const transaction of snapshot.transactions) {
      insertTransaction.run(this.userId, transaction.id, transaction.description, transaction.categoryId, transaction.amount, transaction.date, transaction.plannedExpenseId ?? null, transaction.plannedOccurrenceDate ?? null, transaction.createdAt ?? null)
    }
  }

  private insertPeriod(period: BudgetPeriod): void {
    this.database.prepare(`
      INSERT INTO budget_period (user_id, id, total_amount, reserve_amount, flexible_allocation, planned_allocation, start_date, end_date, is_sample, reserve_log)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET id=excluded.id, total_amount=excluded.total_amount, reserve_amount=excluded.reserve_amount,
        flexible_allocation=excluded.flexible_allocation, planned_allocation=excluded.planned_allocation,
        start_date=excluded.start_date, end_date=excluded.end_date, is_sample=excluded.is_sample, reserve_log=excluded.reserve_log
    `).run(this.userId, period.id, period.totalAmount, period.reserveAmount, period.flexibleAllocation, period.plannedAllocation, period.startDate, period.endDate, period.isSample ? 1 : 0, period.reserveLog?.length ? JSON.stringify(period.reserveLog) : null)
  }

  private inTransaction<T>(operation: () => T): T {
    this.database.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      this.database.exec('COMMIT')
      return result
    } catch (error) {
      this.database.exec('ROLLBACK')
      throw error
    }
  }
}

function validateBudgetSnapshot(snapshot: BudgetSnapshot): void {
  try {
    validateSnapshot(snapshot)
  } catch (error) {
    throw new BudgetValidationError(error instanceof Error ? error.message : 'Budget snapshot is invalid')
  }
}

function sameSnapshot(left: BudgetSnapshot, right: BudgetSnapshot): boolean {
  return JSON.stringify(canonicalSnapshot(left)) === JSON.stringify(canonicalSnapshot(right))
}

function canonicalSnapshot(snapshot: BudgetSnapshot): unknown[] {
  return [
    snapshot.period && [
      snapshot.period.id,
      snapshot.period.totalAmount,
      snapshot.period.reserveAmount,
      snapshot.period.flexibleAllocation,
      snapshot.period.plannedAllocation,
      snapshot.period.startDate,
      snapshot.period.endDate,
      Boolean(snapshot.period.isSample),
      snapshot.period.reserveLog ?? [],
    ],
    [...snapshot.categories].sort((a, b) => a.id.localeCompare(b.id)).map((item) => [
      item.id, item.name, item.mode, item.bucket, item.allocation, item.color, item.icon ?? null, item.defaultCadence ?? null,
    ]),
    [...snapshot.plannedExpenses].sort((a, b) => a.id.localeCompare(b.id)).map((item) => [
      item.id, item.name, item.categoryId, item.amount, item.dueDate, item.cadence, item.endDate ?? null,
    ]),
    [...snapshot.transactions].sort((a, b) => a.id.localeCompare(b.id)).map((item) => [
      item.id, item.description, item.categoryId, item.amount, item.date, item.plannedExpenseId ?? null, item.plannedOccurrenceDate ?? null, item.createdAt ?? null,
    ]),
  ]
}
