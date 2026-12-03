import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TokenObservation } from '@kinsen/budget-domain'
import { budgetRepository } from '../../infrastructure/repositories/dexie-budget-repository'
import { BudgetApiClient } from '../../infrastructure/api/budget-api-client'
import { useElectricityStore } from './electricity-store'

const reading: TokenObservation = {
  id: 'pending-electricity-reading', date: '2026-01-01', sequence: 0, remainingMilliKwh: 10_000,
  refillMilliKwh: null, refillCostIdr: null, refillSource: 'none',
}

describe('electricity account reset lifecycle', () => {
  it('prevents a save that started before reset from restoring cleared meter data', async () => {
    await budgetRepository.clearAccountData()
    let releaseRead!: (observations: TokenObservation[]) => void
    const delayedRead = new Promise<TokenObservation[]>((resolve) => { releaseRead = resolve })
    vi.spyOn(budgetRepository, 'getObservations').mockImplementationOnce(() => delayedRead)

    const pendingSave = useElectricityStore.getState().runMutation((useCases) =>
      useCases.saveObservation(reading, 0, '2026-01-02'),
    )
    await Promise.resolve()
    await budgetRepository.clearAccountData()
    releaseRead([])

    await expect(pendingSave).rejects.toThrow(/reset/i)
    expect(await budgetRepository.getObservations()).toEqual([])
    expect(useElectricityStore.getState()).toMatchObject({ status: 'ready', observations: [], saving: false })
    vi.restoreAllMocks()
  })
})

describe('electricity sync across devices', () => {
  const other: TokenObservation = { ...reading, id: 'from-server', date: '2026-01-05', remainingMilliKwh: 8_000 }
  beforeEach(async () => {
    window.localStorage.clear()
    await budgetRepository.clearAccountData()
    useElectricityStore.setState({ status: 'idle', observations: [] })
  })
  afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear() })

  it('uploads local readings to a brand-new server and tracks the revision', async () => {
    await budgetRepository.replaceAll([reading])
    vi.spyOn(BudgetApiClient.prototype, 'getElectricity').mockResolvedValue({ revision: 0, data: null })
    const put = vi.spyOn(BudgetApiClient.prototype, 'putElectricity').mockResolvedValue({ revision: 1 })
    await useElectricityStore.getState().initialize()
    expect(put).toHaveBeenCalledWith([reading], 0)
    expect(window.localStorage.getItem('kinsen-electricity-revision')).toBe('1')
  })

  it('adopts the server history on a clean device', async () => {
    window.localStorage.setItem('kinsen-electricity-revision', '1')
    await budgetRepository.replaceAll([reading])
    vi.spyOn(BudgetApiClient.prototype, 'getElectricity').mockResolvedValue({ revision: 2, data: [other] })
    const put = vi.spyOn(BudgetApiClient.prototype, 'putElectricity')
    await useElectricityStore.getState().initialize()
    expect(put).not.toHaveBeenCalled()
    expect((await budgetRepository.getObservations()).map((item) => item.id)).toEqual(['from-server'])
    expect(useElectricityStore.getState().observations.map((item) => item.id)).toEqual(['from-server'])
  })

  it('merges unsynced local readings with the server and uploads the union', async () => {
    window.localStorage.setItem('kinsen-electricity-revision', '1')
    window.localStorage.setItem('kinsen-electricity-dirty', '1')
    await budgetRepository.replaceAll([reading])
    vi.spyOn(BudgetApiClient.prototype, 'getElectricity').mockResolvedValue({ revision: 2, data: [other] })
    const put = vi.spyOn(BudgetApiClient.prototype, 'putElectricity').mockResolvedValue({ revision: 3 })
    await useElectricityStore.getState().initialize()
    expect(put.mock.calls[0]![0].map((item) => item.id)).toEqual(['pending-electricity-reading', 'from-server'])
    expect(put.mock.calls[0]![1]).toBe(2)
    expect(window.localStorage.getItem('kinsen-electricity-dirty')).toBeNull()
  })

  it('adopts a reset server (revision > 0, no data) on a clean device', async () => {
    window.localStorage.setItem('kinsen-electricity-revision', '1')
    await budgetRepository.replaceAll([reading])
    vi.spyOn(BudgetApiClient.prototype, 'getElectricity').mockResolvedValue({ revision: 4, data: null })
    const put = vi.spyOn(BudgetApiClient.prototype, 'putElectricity')
    await useElectricityStore.getState().initialize()
    expect(put).not.toHaveBeenCalled()
    expect(await budgetRepository.getObservations()).toEqual([])
  })

  it('restore overwrites the server copy using its current revision', async () => {
    vi.spyOn(BudgetApiClient.prototype, 'getElectricity').mockResolvedValue({ revision: 7, data: [other] })
    const put = vi.spyOn(BudgetApiClient.prototype, 'putElectricity').mockResolvedValue({ revision: 8 })
    await useElectricityStore.getState().replaceAll([reading])
    expect(put).toHaveBeenCalledWith([reading], 7)
    expect((await budgetRepository.getObservations()).map((item) => item.id)).toEqual([reading.id])
    expect(window.localStorage.getItem('kinsen-electricity-revision')).toBe('8')
  })
})
