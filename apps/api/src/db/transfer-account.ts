import { parseArgs } from 'node:util'
import { SqliteBudgetRepository } from '../repositories/sqlite-budget-repository.js'
import { openDatabase, unclaimedUserId } from './database.js'

const usage = `Usage: pnpm --filter @kinsen/api db:transfer-account -- --from-user-id <user_id | ${unclaimedUserId}> --to-user-id <user_id> [--replace]`
const { values } = parseArgs({
  args: process.argv.slice(2).filter((argument) => argument !== '--'),
  options: { 'from-user-id': { type: 'string' }, 'to-user-id': { type: 'string' }, replace: { type: 'boolean', default: false } },
})
const from = values['from-user-id']
const to = values['to-user-id']
const isClerkUserId = (value: string | undefined): value is string => value !== undefined && /^user_[A-Za-z0-9_-]+$/.test(value)
if (!(from === unclaimedUserId || isClerkUserId(from)) || !isClerkUserId(to)) throw new Error(usage)

const database = openDatabase()
try {
  new SqliteBudgetRepository(database, from).moveDataTo(new SqliteBudgetRepository(database, to), { replace: values.replace })
  console.log(`Moved all Kinsen data from ${from} to ${to}.`)
} finally {
  database.close()
}
