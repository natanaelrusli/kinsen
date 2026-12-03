import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { validateElectricityHistory, type TokenObservation } from '@kinsen/budget-domain'
import { budgetRepository } from './dexie-budget-repository'

const reading = (id: string, date: string, sequence: number, remainingMilliKwh: number): TokenObservation =>
  ({ id, date, sequence, remainingMilliKwh, refillMilliKwh: null, refillCostIdr: null, refillSource: 'none' })

describe('electricity replaceAll', () => {
  beforeEach(async () => { await budgetRepository.clearAccountData() })

  it('replaces the whole history, keeping the (date, sequence) uniqueness invariant', async () => {
    await budgetRepository.saveObservation(reading('old', '2026-10-01', 0, 90_000), 0, '2026-12-03')
    const next = [reading('b', '2026-11-10', 1, 30_000), reading('a', '2026-11-10', 0, 40_000), reading('c', '2026-11-01', 0, 50_000)]
    await budgetRepository.replaceAll(next)
    const stored = await budgetRepository.getObservations()
    expect(stored.map((item) => item.id)).toEqual(['c', 'a', 'b'])
    expect(validateElectricityHistory(stored, '2026-12-03').errors).toEqual([])
    // Writing a conflicting (date, sequence) pair must be refused by the unique index, leaving the previous history intact.
    await expect(budgetRepository.replaceAll([reading('x', '2026-11-10', 0, 1), reading('y', '2026-11-10', 0, 2)])).rejects.toThrow()
    expect((await budgetRepository.getObservations()).map((item) => item.id)).toEqual(['c', 'a', 'b'])
  })

  it('refuses to run after account data was reset since the caller started', async () => {
    const epoch = budgetRepository.getMutationEpoch()
    await budgetRepository.clearAccountData()
    await expect(budgetRepository.replaceAll([reading('a', '2026-11-10', 0, 1)], epoch)).rejects.toThrow(/reset/i)
    expect(await budgetRepository.getObservations()).toEqual([])
  })

  it('accepts an empty history', async () => {
    await budgetRepository.replaceAll([reading('a', '2026-11-10', 0, 1)])
    await budgetRepository.replaceAll([])
    expect(await budgetRepository.getObservations()).toEqual([])
  })
})
