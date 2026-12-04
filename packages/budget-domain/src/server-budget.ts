import { parseDateOnly } from './date-only.js'
import { validateSnapshot } from './engine.js'
import type { BudgetSnapshot } from './model.js'

/**
 * Dry run of what the Kinsen API accepts for a budget upload (`snapshotSchema` in apps/api/src/http/schemas.ts, then `validateSnapshot`
 * WITHOUT subscriptions). Keep in sync with that schema; an API test asserts both agree.
 * Returns an actionable message, or null when the server will accept the budget.
 */

type Rec = Record<string, unknown>
type Check = (value: unknown) => string | null
interface Field { check: Check; optional?: boolean }

const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value)
const idCheck: Check = (v) => typeof v === 'string' && v.length >= 1 && v.length <= 200 ? null : 'must be text of 1 to 200 characters'
const amountCheck: Check = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? null : 'must be a whole number of 0 or more'
const positiveCheck: Check = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? null : 'must be a whole number above 0'
const dateCheck: Check = (v) => {
  if (typeof v !== 'string') return 'must be a date'
  try { parseDateOnly(v); return null } catch { return 'must be a valid YYYY-MM-DD date' }
}
const textCheck = (max: number): Check => (v) => typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= max ? null : `must be 1 to ${max} characters`
const enumCheck = (...values: string[]): Check => (v) => typeof v === 'string' && values.includes(v) ? null : `must be one of ${values.join(', ')}`
const regexCheck = (pattern: RegExp, hint: string): Check => (v) => typeof v === 'string' && pattern.test(v) ? null : hint
const nullable = (check: Check): Check => (v) => v === null ? null : check(v)

const periodFields: Record<string, Field> = {
  id: { check: idCheck }, totalAmount: { check: amountCheck }, reserveAmount: { check: amountCheck }, flexibleAllocation: { check: amountCheck },
  plannedAllocation: { check: amountCheck }, startDate: { check: dateCheck }, endDate: { check: dateCheck },
  isSample: { check: (v) => typeof v === 'boolean' ? null : 'must be true or false', optional: true },
  reserveLog: { check: (v) => Array.isArray(v) && v.length <= 100 ? null : 'must be a list of at most 100 entries', optional: true },
}
const categoryFields: Record<string, Field> = {
  id: { check: idCheck }, name: { check: textCheck(40) }, mode: { check: enumCheck('DAILY', 'PERIOD', 'SCHEDULED') },
  bucket: { check: enumCheck('FLEXIBLE', 'PLANNED') }, allocation: { check: amountCheck },
  color: { check: regexCheck(/^#[\da-fA-F]{6}$/, 'must be a color like #1a2b3c') },
  icon: { check: regexCheck(/^[a-z0-9-]{1,32}$/, 'must be 1 to 32 lowercase letters, digits or dashes'), optional: true },
  defaultCadence: { check: enumCheck('WEEKLY', 'MONTHLY'), optional: true },
}
const plannedFields: Record<string, Field> = {
  id: { check: idCheck }, name: { check: textCheck(80) }, categoryId: { check: idCheck }, amount: { check: positiveCheck },
  dueDate: { check: dateCheck }, cadence: { check: nullable(enumCheck('WEEKLY', 'MONTHLY')) }, endDate: { check: dateCheck, optional: true },
}
const transactionFields: Record<string, Field> = {
  id: { check: idCheck }, description: { check: textCheck(100) }, categoryId: { check: idCheck }, amount: { check: positiveCheck },
  date: { check: dateCheck }, plannedExpenseId: { check: idCheck, optional: true }, plannedOccurrenceDate: { check: dateCheck, optional: true },
  createdAt: { check: (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 ? null : 'must be a whole number of 0 or more', optional: true },
}

function checkObject(value: unknown, fields: Record<string, Field>, label: string): string | null {
  if (!isRec(value)) return `${label} is not an object`
  for (const key of Object.keys(value)) {
    if (value[key] !== undefined && !(key in fields)) return `${label} has an unsupported field "${key}"`
  }
  for (const [key, field] of Object.entries(fields)) {
    const entry = value[key]
    if (entry === undefined) { if (field.optional) continue; return `${label}: "${key}" is missing` }
    const problem = field.check(entry)
    if (problem) return `${label}: "${key}" ${problem}`
  }
  return null
}

function describe(kind: string, value: unknown, index: number): string {
  const name = isRec(value) && typeof value.name === 'string' ? value.name : isRec(value) && typeof value.description === 'string' ? value.description : null
  return name ? `${kind} "${name.length > 30 ? `${name.slice(0, 30)}…` : name}"` : `${kind} #${index + 1}`
}

/** The app can hold transactions paid against subscription rules, but the server validates the budget without subscriptions and rejects them. */
export function subscriptionLinkedProblem(budget: BudgetSnapshot): string | null {
  const plannedIds = new Set(budget.plannedExpenses.map((expense) => expense.id))
  const count = budget.transactions.filter((t) => t.plannedExpenseId?.startsWith('subscription:') && !plannedIds.has(t.plannedExpenseId)).length
  if (count === 0) return null
  return `${count} ${count === 1 ? 'transaction is' : 'transactions are'} linked to subscription payments, which the server cannot store yet, so this backup cannot be restored.`
}

export function serverBudgetProblem(budget: BudgetSnapshot): string | null {
  const prefix = 'The server cannot accept the budget in this backup: '
  const fail = (message: string) => prefix + message + '.'
  const raw = budget as unknown
  if (!isRec(raw)) return fail('it is not an object')
  for (const key of Object.keys(raw)) {
    if (raw[key] !== undefined && !['period', 'categories', 'plannedExpenses', 'transactions'].includes(key)) return fail(`unsupported section "${key}"`)
  }
  if (raw.period === undefined) return fail('the budget period is missing')
  if (raw.period !== null) { const problem = checkObject(raw.period, periodFields, 'the budget period'); if (problem) return fail(problem) }
  const lists: Array<[string, string, Record<string, Field>]> = [
    ['categories', 'category', categoryFields], ['plannedExpenses', 'planned expense', plannedFields], ['transactions', 'transaction', transactionFields],
  ]
  for (const [key, kind, fields] of lists) {
    const items = raw[key]
    if (!Array.isArray(items)) return fail(`"${key}" must be a list`)
    for (const [index, item] of items.entries()) {
      const problem = checkObject(item, fields, describe(kind, item, index))
      if (problem) return fail(problem)
    }
  }
  const linked = subscriptionLinkedProblem(budget)
  if (linked) return linked
  try { validateSnapshot({ ...budget, subscriptions: [] }) } catch (error) {
    return fail(error instanceof Error && error.message ? error.message : 'it is invalid')
  }
  return null
}
