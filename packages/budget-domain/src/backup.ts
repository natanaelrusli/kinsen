import type { AssetData } from './assets.js'
import { validateAssetData } from './assets.js'
import type { TokenObservation } from './electricity.js'
import { validateElectricityHistory } from './electricity.js'
import { validateSnapshot } from './engine.js'
import type { BudgetSnapshot, DateOnly, Subscription } from './model.js'
import { serverBudgetProblem, subscriptionLinkedProblem } from './server-budget.js'

export const BACKUP_FORMAT = 'kinsen-backup'
export const BACKUP_VERSION = 1
const MAX_BACKUP_CHARS = 20 * 1024 * 1024

export interface KinsenBackup {
  format: typeof BACKUP_FORMAT
  version: number
  /** ISO timestamp. */
  exportedAt: string
  /** Budget snapshot without `subscriptions` (kept separately). */
  budget: BudgetSnapshot
  assets: AssetData
  electricity: TokenObservation[]
  subscriptions: Subscription[]
  /** Opaque preference object; the app validates it on restore. */
  preferences: Record<string, unknown>
}

export interface BackupSummary {
  exportedAt: string
  transactions: number
  categories: number
  plannedExpenses: number
  assets: number
  liabilities: number
  assetEntries: number
  electricityReadings: number
  subscriptions: number
  periodStart: DateOnly | null
  periodEnd: DateOnly | null
  isSampleBudget: boolean
}

export type ParseBackupResult =
  | { ok: true; backup: KinsenBackup; summary: BackupSummary; warnings: string[] }
  | { ok: false; error: string }

function jsonCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function createBackup(parts: {
  budget: BudgetSnapshot
  assets: AssetData
  electricity: readonly TokenObservation[]
  subscriptions: readonly Subscription[]
  preferences: Record<string, unknown>
}, now: Date = new Date()): KinsenBackup {
  const { subscriptions: _embedded, ...budget } = parts.budget
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    budget: jsonCopy(budget),
    assets: jsonCopy(parts.assets),
    electricity: jsonCopy([...parts.electricity]),
    subscriptions: jsonCopy([...parts.subscriptions]),
    preferences: jsonCopy(parts.preferences),
  }
}

export function summarizeBackup(backup: KinsenBackup): BackupSummary {
  const period = backup.budget.period
  return {
    exportedAt: backup.exportedAt,
    transactions: backup.budget.transactions.length,
    categories: backup.budget.categories.length,
    plannedExpenses: backup.budget.plannedExpenses.length,
    assets: backup.assets.assets.length,
    liabilities: backup.assets.liabilities.length,
    assetEntries: backup.assets.assetEntries.length,
    electricityReadings: backup.electricity.length,
    subscriptions: backup.subscriptions.length,
    periodStart: period?.startDate ?? null,
    periodEnd: period?.endDate ?? null,
    isSampleBudget: period?.isSample === true,
  }
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stripUnsafeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUnsafeKeys)
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (!UNSAFE_KEYS.has(key)) out[key] = stripUnsafeKeys(entry)
    }
    return out
  }
  return value
}

function message(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'unknown problem'
}

/** Returns the first duplicate or missing id in `items`, or null when all ids are unique non-empty strings. */
function idProblem(items: unknown[]): string | null {
  const seen = new Set<unknown>()
  for (const item of items) {
    if (!isPlainObject(item)) return 'contains an entry that is not an object'
    const id = item.id
    if (typeof id !== 'string' || !id) return 'contains an entry without an id'
    if (seen.has(id)) return `contains a duplicate id (${id})`
    seen.add(id)
  }
  return null
}

function fail(error: string): ParseBackupResult {
  return { ok: false, error }
}

export function parseBackup(text: string, today: DateOnly): ParseBackupResult {
  try {
    return parseBackupUnsafe(text, today)
  } catch (error) {
    return fail(`This file could not be read as a Kinsen backup: ${message(error)}`)
  }
}

function parseBackupUnsafe(text: string, today: DateOnly): ParseBackupResult {
  if (typeof text !== 'string') return fail('This file is not a Kinsen backup.')
  if (text.length > MAX_BACKUP_CHARS) return fail('This backup file is too large (over 20 MB).')
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return fail('This file is not valid JSON, so it cannot be a Kinsen backup.') }
  if (!isPlainObject(raw)) return fail('This file is not a Kinsen backup.')
  if (raw.format !== BACKUP_FORMAT) return fail('This file is not a Kinsen backup.')
  const version = raw.version
  if (typeof version !== 'number' || !Number.isInteger(version)) return fail('This backup has a missing or invalid version number.')
  if (version > BACKUP_VERSION) return fail('This backup was made by a newer version of Kinsen. Update the app and try again.')
  if (version < 1) return fail('This backup has a missing or invalid version number.')

  const { budget: rawBudget, assets: rawAssets, electricity: rawElectricity, subscriptions: rawSubscriptions, preferences: rawPreferences } = raw
  if (!isPlainObject(rawBudget)) return fail('This backup is missing its budget section.')
  if (!isPlainObject(rawAssets)) return fail('This backup is missing its assets section.')
  if (!Array.isArray(rawElectricity)) return fail('This backup is missing its electricity readings section.')
  if (!Array.isArray(rawSubscriptions)) return fail('This backup is missing its subscriptions section.')
  if (!isPlainObject(rawPreferences)) return fail('This backup is missing its preferences section.')

  for (const key of ['categories', 'plannedExpenses', 'transactions'] as const) {
    if (!Array.isArray(rawBudget[key])) return fail(`The budget in this backup is invalid: "${key}" must be a list.`)
  }
  if (rawBudget.period !== null && !isPlainObject(rawBudget.period)) return fail('The budget in this backup is invalid: "period" must be an object or null.')
  for (const key of ['assets', 'assetEntries', 'valuations', 'liabilities', 'liabilityEntries'] as const) {
    if (!Array.isArray(rawAssets[key])) return fail(`The assets in this backup are invalid: "${key}" must be a list.`)
  }

  const exportedAt = typeof raw.exportedAt === 'string' && !Number.isNaN(Date.parse(raw.exportedAt)) ? raw.exportedAt : null
  if (exportedAt === null) return fail('This backup has a missing or invalid export time.')

  // Deep copy; only known keys, so unknown extras never reach the result.
  const budget = jsonCopy({
    period: rawBudget.period ?? null,
    categories: rawBudget.categories,
    plannedExpenses: rawBudget.plannedExpenses,
    transactions: rawBudget.transactions,
  }) as unknown as BudgetSnapshot
  const assets = jsonCopy({
    assets: rawAssets.assets,
    assetEntries: rawAssets.assetEntries,
    valuations: rawAssets.valuations,
    liabilities: rawAssets.liabilities,
    liabilityEntries: rawAssets.liabilityEntries,
  }) as unknown as AssetData
  const electricityKeys = ['id', 'date', 'sequence', 'remainingMilliKwh', 'refillMilliKwh', 'refillCostIdr', 'refillSource', 'note', 'sourceReference'] as const
  const electricity = jsonCopy(rawElectricity.map((row) => isPlainObject(row)
    ? Object.fromEntries(electricityKeys.filter((key) => row[key] !== undefined).map((key) => [key, row[key]]))
    : row)) as unknown as TokenObservation[]
  const subscriptions = jsonCopy(rawSubscriptions) as unknown as Subscription[]
  const preferences = stripUnsafeKeys(rawPreferences) as Record<string, unknown>

  const collections: Array<[string, string, unknown[]]> = [
    ['budget', 'transactions', budget.transactions],
    ['budget', 'categories', budget.categories],
    ['budget', 'planned expenses', budget.plannedExpenses],
    ['assets', 'assets', assets.assets],
    ['assets', 'asset activity', assets.assetEntries],
    ['assets', 'valuations', assets.valuations],
    ['assets', 'liabilities', assets.liabilities],
    ['assets', 'liability activity', assets.liabilityEntries],
    ['electricity readings', 'readings', electricity],
    ['subscriptions', 'subscriptions', subscriptions],
  ]
  for (const [section, label, items] of collections) {
    const problem = idProblem(items)
    if (problem) return fail(`The ${section} in this backup are invalid: the ${label} list ${problem}.`.replace('budget in this backup are', 'budget in this backup is'))
  }

  for (const subscription of subscriptions) {
    if (!Array.isArray(subscription.segments)) return fail('The subscriptions in this backup are invalid: a subscription has no segments list.')
    for (const segment of subscription.segments) {
      if (!isPlainObject(segment) || typeof segment.id !== 'string') return fail('The subscriptions in this backup are invalid: a segment is malformed.')
    }
    const segmentProblem = idProblem(subscription.segments)
    if (segmentProblem) return fail(`The subscriptions in this backup are invalid: a segment list ${segmentProblem}.`)
  }

  const linkedProblem = subscriptionLinkedProblem(budget)
  if (linkedProblem) return fail(linkedProblem)
  try { validateSnapshot({ ...budget, subscriptions }) } catch (error) { return fail(`The budget in this backup is invalid: ${message(error)}`) }
  // What the server will accept is a stricter view than the app's own.
  const serverProblem = serverBudgetProblem(budget)
  if (serverProblem) return fail(serverProblem)
  try { validateAssetData(assets) } catch (error) { return fail(`The assets in this backup are invalid: ${message(error)}`) }

  const warnings: string[] = []
  let electricityResult
  try { electricityResult = validateElectricityHistory(electricity, today) } catch (error) { return fail(`The electricity readings in this backup are invalid: ${message(error)}`) }
  // A reading dated after `today` is legitimate when the restoring device's clock is behind the exporting one.
  const hardErrors = electricityResult.errors.filter(issue => issue.code !== 'future_observation')
  if (hardErrors.length) return fail(`The electricity readings in this backup are invalid: ${hardErrors[0]!.message}`)
  if (electricityResult.errors.length > hardErrors.length) warnings.push('Some electricity readings are dated in the future relative to this device. They were kept.')
  for (const warning of electricityResult.warnings) warnings.push(`Electricity: ${warning.message}`)

  const backup: KinsenBackup = { format: BACKUP_FORMAT, version, exportedAt, budget, assets, electricity, subscriptions, preferences }
  return { ok: true, backup, summary: summarizeBackup(backup), warnings }
}
