import { chmodSync, mkdirSync } from 'node:fs'
import { dirname, isAbsolute, join, parse, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const schemaV1 = `
  CREATE TABLE budget_period (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    id TEXT NOT NULL UNIQUE,
    total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
    reserve_amount INTEGER NOT NULL CHECK (reserve_amount >= 0),
    flexible_allocation INTEGER NOT NULL CHECK (flexible_allocation >= 0),
    planned_allocation INTEGER NOT NULL CHECK (planned_allocation >= 0),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    is_sample INTEGER NOT NULL DEFAULT 0 CHECK (is_sample IN (0, 1))
  );
  CREATE TABLE categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('DAILY', 'PERIOD', 'SCHEDULED')),
    bucket TEXT NOT NULL CHECK (bucket IN ('FLEXIBLE', 'PLANNED')),
    allocation INTEGER NOT NULL CHECK (allocation >= 0),
    color TEXT NOT NULL,
    default_cadence TEXT CHECK (default_cadence IN ('WEEKLY', 'MONTHLY') OR default_cadence IS NULL)
  );
  CREATE TABLE planned_expenses (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category_id TEXT NOT NULL REFERENCES categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    amount INTEGER NOT NULL CHECK (amount > 0),
    due_date TEXT NOT NULL,
    cadence TEXT CHECK (cadence IN ('WEEKLY', 'MONTHLY') OR cadence IS NULL),
    end_date TEXT
  );
  CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    description TEXT NOT NULL,
    category_id TEXT NOT NULL REFERENCES categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    amount INTEGER NOT NULL CHECK (amount > 0),
    date TEXT NOT NULL,
    planned_expense_id TEXT REFERENCES planned_expenses(id) ON UPDATE CASCADE ON DELETE SET NULL,
    planned_occurrence_date TEXT,
    CHECK ((planned_expense_id IS NULL AND planned_occurrence_date IS NULL) OR (planned_expense_id IS NOT NULL AND planned_occurrence_date IS NOT NULL))
  );
  CREATE INDEX planned_expenses_category_idx ON planned_expenses(category_id);
  CREATE INDEX transactions_category_idx ON transactions(category_id);
  CREATE INDEX transactions_planned_expense_idx ON transactions(planned_expense_id);
`

const schemaV2 = `
  CREATE TABLE app_owner (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    user_id TEXT NOT NULL UNIQUE
  );
`
const schemaV3 = `
  ALTER TABLE app_owner ADD COLUMN data_generation INTEGER NOT NULL DEFAULT 0 CHECK (data_generation >= 0);
`
const schemaV4 = `
  ALTER TABLE categories ADD COLUMN icon TEXT;
`

const schemaV5 = `
  CREATE TABLE IF NOT EXISTS asset_snapshot (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    data TEXT NOT NULL
  );
`

const schemaV6 = `
  ALTER TABLE transactions ADD COLUMN created_at INTEGER;
`

const schemaV7 = `
  CREATE TABLE IF NOT EXISTS electricity_snapshot (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    data TEXT NOT NULL
  );
`

const schemaV8 = `
  ALTER TABLE budget_period ADD COLUMN reserve_log TEXT;
`

const schemaV9 = `
  CREATE TABLE IF NOT EXISTS sync_document (
    key TEXT PRIMARY KEY,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    data TEXT NOT NULL
  );
`

/** Owner of rows written before the API knew about accounts. No Clerk user id can equal it, so nobody reads them until db:transfer-account moves them. */
export const unclaimedUserId = 'unclaimed'

// Every row belongs to one Clerk user. Record ids are only unique within an account (each new account starts from the same sample ids).
const schemaV10 = `
  ALTER TABLE transactions RENAME TO transactions_v9;
  ALTER TABLE planned_expenses RENAME TO planned_expenses_v9;
  ALTER TABLE categories RENAME TO categories_v9;
  ALTER TABLE budget_period RENAME TO budget_period_v9;
  ALTER TABLE asset_snapshot RENAME TO asset_snapshot_v9;
  ALTER TABLE electricity_snapshot RENAME TO electricity_snapshot_v9;
  ALTER TABLE sync_document RENAME TO sync_document_v9;

  CREATE TABLE account_generation (
    user_id TEXT PRIMARY KEY,
    data_generation INTEGER NOT NULL DEFAULT 0 CHECK (data_generation >= 0)
  );
  INSERT INTO account_generation SELECT user_id, data_generation FROM app_owner;

  CREATE TABLE budget_period (
    user_id TEXT PRIMARY KEY,
    id TEXT NOT NULL,
    total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
    reserve_amount INTEGER NOT NULL CHECK (reserve_amount >= 0),
    flexible_allocation INTEGER NOT NULL CHECK (flexible_allocation >= 0),
    planned_allocation INTEGER NOT NULL CHECK (planned_allocation >= 0),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    is_sample INTEGER NOT NULL DEFAULT 0 CHECK (is_sample IN (0, 1)),
    reserve_log TEXT
  );
  INSERT INTO budget_period (user_id, id, total_amount, reserve_amount, flexible_allocation, planned_allocation, start_date, end_date, is_sample, reserve_log)
    SELECT COALESCE((SELECT user_id FROM app_owner), '${unclaimedUserId}'), id, total_amount, reserve_amount, flexible_allocation, planned_allocation, start_date, end_date, is_sample, reserve_log FROM budget_period_v9;

  CREATE TABLE categories (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('DAILY', 'PERIOD', 'SCHEDULED')),
    bucket TEXT NOT NULL CHECK (bucket IN ('FLEXIBLE', 'PLANNED')),
    allocation INTEGER NOT NULL CHECK (allocation >= 0),
    color TEXT NOT NULL,
    icon TEXT,
    default_cadence TEXT CHECK (default_cadence IN ('WEEKLY', 'MONTHLY') OR default_cadence IS NULL),
    PRIMARY KEY (user_id, id)
  );
  INSERT INTO categories (user_id, id, name, mode, bucket, allocation, color, icon, default_cadence)
    SELECT COALESCE((SELECT user_id FROM app_owner), '${unclaimedUserId}'), id, name, mode, bucket, allocation, color, icon, default_cadence FROM categories_v9;

  CREATE TABLE planned_expenses (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    category_id TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    due_date TEXT NOT NULL,
    cadence TEXT CHECK (cadence IN ('WEEKLY', 'MONTHLY') OR cadence IS NULL),
    end_date TEXT,
    PRIMARY KEY (user_id, id),
    FOREIGN KEY (user_id, category_id) REFERENCES categories(user_id, id) ON DELETE RESTRICT
  );
  INSERT INTO planned_expenses (user_id, id, name, category_id, amount, due_date, cadence, end_date)
    SELECT COALESCE((SELECT user_id FROM app_owner), '${unclaimedUserId}'), id, name, category_id, amount, due_date, cadence, end_date FROM planned_expenses_v9;

  CREATE TABLE transactions (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    description TEXT NOT NULL,
    category_id TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    date TEXT NOT NULL,
    planned_expense_id TEXT,
    planned_occurrence_date TEXT,
    created_at INTEGER,
    PRIMARY KEY (user_id, id),
    FOREIGN KEY (user_id, category_id) REFERENCES categories(user_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (user_id, planned_expense_id) REFERENCES planned_expenses(user_id, id) ON DELETE RESTRICT,
    CHECK ((planned_expense_id IS NULL AND planned_occurrence_date IS NULL) OR (planned_expense_id IS NOT NULL AND planned_occurrence_date IS NOT NULL))
  );
  INSERT INTO transactions (user_id, id, description, category_id, amount, date, planned_expense_id, planned_occurrence_date, created_at)
    SELECT COALESCE((SELECT user_id FROM app_owner), '${unclaimedUserId}'), id, description, category_id, amount, date, planned_expense_id, planned_occurrence_date, created_at FROM transactions_v9;

  CREATE TABLE asset_snapshot (
    user_id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    data TEXT NOT NULL
  );
  INSERT INTO asset_snapshot SELECT COALESCE((SELECT user_id FROM app_owner), '${unclaimedUserId}'), revision, data FROM asset_snapshot_v9;

  CREATE TABLE electricity_snapshot (
    user_id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    data TEXT NOT NULL
  );
  INSERT INTO electricity_snapshot SELECT COALESCE((SELECT user_id FROM app_owner), '${unclaimedUserId}'), revision, data FROM electricity_snapshot_v9;

  CREATE TABLE sync_document (
    user_id TEXT NOT NULL,
    key TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    data TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
  );
  INSERT INTO sync_document (user_id, key, revision, data)
    SELECT COALESCE((SELECT user_id FROM app_owner), '${unclaimedUserId}'), key, revision, data FROM sync_document_v9;

  DROP TABLE transactions_v9;
  DROP TABLE planned_expenses_v9;
  DROP TABLE categories_v9;
  DROP TABLE budget_period_v9;
  DROP TABLE asset_snapshot_v9;
  DROP TABLE electricity_snapshot_v9;
  DROP TABLE sync_document_v9;
  DROP TABLE app_owner;

  CREATE INDEX planned_expenses_category_idx ON planned_expenses(user_id, category_id);
  CREATE INDEX transactions_category_idx ON transactions(user_id, category_id);
  CREATE INDEX transactions_planned_expense_idx ON transactions(user_id, planned_expense_id);
`

const latestSchemaVersion = 10

/** `through` stops at an older schema version; only the migration tests pass it. */
export function migrateDatabase(database: DatabaseSync, through = Infinity): void {
  database.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
  const row = database.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number | null }
  let version = row.version ?? 0
  if (version < 1 && through >= 1) {
    applyMigration(database, 1, schemaV1)
    version = 1
  }
  if (version < 2 && through >= 2) applyMigration(database, 2, schemaV2)

  if (version < 3 && through >= 3) applyMigration(database, 3, schemaV3)
  if (version < 4 && through >= 4) {
    const hasIcon = database.prepare("SELECT 1 FROM pragma_table_info('categories') WHERE name = 'icon'").get()
    applyMigration(database, 4, hasIcon ? '' : schemaV4)
    version = 4
  }
  if (version < 5 && through >= 5) {
    applyMigration(database, 5, schemaV5)
    version = 5
  }
  if (version < 6 && through >= 6) {
    const hasCreatedAt = database.prepare("SELECT 1 FROM pragma_table_info('transactions') WHERE name = 'created_at'").get()
    applyMigration(database, 6, hasCreatedAt ? '' : schemaV6)
    version = 6
  }
  if (version < 7 && through >= 7) {
    applyMigration(database, 7, schemaV7)
    version = 7
  }
  if (version < 8 && through >= 8) {
    const hasReserveLog = database.prepare("SELECT 1 FROM pragma_table_info('budget_period') WHERE name = 'reserve_log'").get()
    applyMigration(database, 8, hasReserveLog ? '' : schemaV8)
    version = 8
  }
  if (version < 9 && through >= 9) applyMigration(database, 9, schemaV9)
  if (version < 10 && through >= 10) applyMigration(database, 10, schemaV10)
}

function applyMigration(database: DatabaseSync, version: number, schema: string): void {
  database.exec('BEGIN IMMEDIATE')
  try {
    database.exec(schema)
    database.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(version, new Date().toISOString())
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

/** Migrations cannot be undone, so an existing database is copied before its schema changes. A failed copy stops the migration. */
function backupBeforeMigration(database: DatabaseSync, filePath: string): void {
  if (!database.prepare("SELECT 1 FROM sqlite_master WHERE name = 'schema_migrations'").get()) return
  const { version } = database.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number | null }
  if (version === null || version >= latestSchemaVersion) return
  const directory = join(dirname(filePath), 'backups')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const backupPath = join(directory, `${parse(filePath).name}-before-v${latestSchemaVersion}-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`)
  database.prepare('VACUUM INTO ?').run(backupPath)
  chmodSync(backupPath, 0o600)
  console.log(`Backed up the database to ${backupPath} before upgrading it from schema ${version} to ${latestSchemaVersion}.`)
}

export function openDatabase(location = process.env.DATABASE_PATH ?? 'data/kinsen.sqlite'): DatabaseSync {
  const filePath = location === ':memory:' ? location : isAbsolute(location) ? location : resolve(process.cwd(), location)
  if (filePath !== ':memory:') mkdirSync(dirname(filePath), { recursive: true })
  const database = new DatabaseSync(filePath)
  database.exec('PRAGMA foreign_keys = ON')
  if (filePath !== ':memory:') database.exec('PRAGMA journal_mode = WAL')
  try {
    if (filePath !== ':memory:') backupBeforeMigration(database, filePath)
    migrateDatabase(database)
  } catch (error) {
    database.close()
    throw error
  }
  return database
}
