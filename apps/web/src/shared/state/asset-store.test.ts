import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGoldValuation, type AssetAccount, type GoldPriceQuote, type GoldPriceResponse, type GoldPriceSource } from '@kinsen/budget-domain'
import { budgetRepository } from '../../infrastructure/repositories/dexie-budget-repository'
import { BudgetApiClient } from '../../infrastructure/api/budget-api-client'
import { localToday } from '../format/date'
import { isAssetSyncInFlight, useAssetStore } from './asset-store'

const today = localToday()
function holding(id: string, source: GoldPriceSource = 'logammulia'): AssetAccount {
  return { id, name: id, type: 'GOLD', institution: 'Home', nativeCurrency: 'IDR', balanceMode: 'VALUATION', createdAt: today,
    goldPricing: { source, materialType: 'Bar', weightGrams: '5', lineKey: '', units: '2', revision: id } }
}
function response(source: GoldPriceSource, price = 100): GoldPriceResponse {
  return { source, fetchedAt: new Date().toISOString(), quotes: [{ source, materialType: 'Bar', weightGrams: '5', lineKey: '', displayName: source, sellPrice: price, recordedDate: today }] }
}
async function seed(asset: AssetAccount) {
  const quote: GoldPriceQuote = response(asset.goldPricing!.source).quotes[0]!
  await budgetRepository.createAsset(asset, { valuation: createGoldValuation(asset, quote, today, 1, `${asset.id}-open`) })
}

beforeEach(async () => {
  await budgetRepository.clearAccountData()
  vi.restoreAllMocks()
  useAssetStore.setState({ status: 'idle' })
})
afterEach(() => vi.restoreAllMocks())

describe('gold refresh lifecycle', () => {
  it('keeps local data ready during failure and throttles failed sources until explicit refresh', async () => {
    await seed(holding('gold'))
    const fetch = vi.spyOn(BudgetApiClient.prototype, 'getGoldPrices').mockRejectedValue(new Error('Provider unavailable'))
    await useAssetStore.getState().initialize()
    await useAssetStore.getState().refreshGoldPrices()
    expect(useAssetStore.getState().status).toBe('ready')
    expect(useAssetStore.getState().saving).toBe(false)
    expect(useAssetStore.getState().data.valuations[0]!.valueIdr).toBe(200)
    expect(useAssetStore.getState().goldErrors.gold).toBe('Provider unavailable')
    await useAssetStore.getState().refreshGoldPrices()
    expect(fetch).toHaveBeenCalledTimes(1)
    fetch.mockResolvedValue(response('logammulia', 120))
    await useAssetStore.getState().refreshGoldPrices(true)
    expect(useAssetStore.getState().data.valuations.map(value => value.valueIdr)).toContain(240)
    expect(useAssetStore.getState().goldErrors).toEqual({})
  })
  it('coalesces catalog and refresh requests while allowing another source to succeed', async () => {
    await seed(holding('a'))
    await seed(holding('b', 'galeri24'))
    await useAssetStore.getState().refresh()
    let resolve!: (value: GoldPriceResponse) => void
    const pending = new Promise<GoldPriceResponse>(done => { resolve = done })
    const fetch = vi.spyOn(BudgetApiClient.prototype, 'getGoldPrices').mockImplementation(source => source === 'logammulia' ? pending : Promise.reject(new Error('Unavailable')))
    const catalog = useAssetStore.getState().loadGoldPrices('logammulia')
    const refresh = useAssetStore.getState().refreshGoldPrices()
    resolve(response('logammulia', 130))
    await Promise.all([catalog, refresh])
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(useAssetStore.getState().data.valuations.filter(value => value.assetId === 'a').map(value => value.valueIdr)).toEqual([200, 260])
    expect(useAssetStore.getState().data.valuations.filter(value => value.assetId === 'b').map(value => value.valueIdr)).toEqual([200])
    expect(useAssetStore.getState().goldErrors).toEqual({ b: 'Unavailable' })
  })
  it('rejects older provider prices without overwriting a saved value', async () => {
    await seed(holding('gold'))
    await useAssetStore.getState().refresh()
    const old = response('logammulia', 999)
    old.quotes[0]!.recordedDate = '2020-01-01'
    vi.spyOn(BudgetApiClient.prototype, 'getGoldPrices').mockResolvedValue(old)
    await useAssetStore.getState().refreshGoldPrices(true)
    expect(useAssetStore.getState().data.valuations.map(value => value.valueIdr)).toEqual([200])
    expect(useAssetStore.getState().goldErrors.gold).toMatch(/older gold price/)
  })
  it('never republishes local data loaded before a reset', async () => {
    await seed(holding('old'))
    const previous = await budgetRepository.getAssetData()
    let resolve!: (value: typeof previous) => void
    const pending = new Promise<typeof previous>(done => { resolve = done })
    vi.spyOn(budgetRepository, 'getAssetData').mockReturnValueOnce(pending)
    const loading = useAssetStore.getState().initialize()
    await budgetRepository.clearAccountData()
    resolve(previous)
    await loading
    expect(useAssetStore.getState().status).toBe('ready')
    expect(useAssetStore.getState().data.assets).toEqual([])
    expect(useAssetStore.getState().data.valuations).toEqual([])
  })
  it('discards pending quote results after account clear and does not clear newer requests', async () => {
    await seed(holding('old'))
    await useAssetStore.getState().refresh()
    let resolve!: (value: GoldPriceResponse) => void
    const pending = new Promise<GoldPriceResponse>(done => { resolve = done })
    const fetch = vi.spyOn(BudgetApiClient.prototype, 'getGoldPrices').mockReturnValueOnce(pending).mockResolvedValue(response('logammulia', 150))
    const obsolete = useAssetStore.getState().refreshGoldPrices(true)
    await budgetRepository.clearAccountData()
    await seed(holding('new'))
    await useAssetStore.getState().refresh()
    await useAssetStore.getState().refreshGoldPrices(true)
    resolve(response('logammulia', 999))
    await obsolete
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(useAssetStore.getState().data.assets.map(asset => asset.id)).toEqual(['new'])
    expect(useAssetStore.getState().data.valuations.map(value => value.valueIdr)).toEqual([200, 300])
    expect(useAssetStore.getState().goldRefreshing).toBe(false)
    expect(useAssetStore.getState().goldErrors).toEqual({})
    expect(useAssetStore.getState().goldPrices.logammulia!.quotes[0]!.sellPrice).toBe(150)
  })
})

describe('replaceAll (restore)', () => {
  const data = {
    assets: [{ id: 'bank', name: 'Bank', type: 'BANK_ACCOUNT', institution: 'BCA', nativeCurrency: 'IDR', balanceMode: 'LEDGER', createdAt: '2024-01-01' } as AssetAccount],
    assetEntries: [{ id: 'open', assetId: 'bank', date: '2024-01-01', kind: 'OPENING_BALANCE' as const, amountMinor: 100 }],
    valuations: [], liabilities: [], liabilityEntries: [],
  }

  it('overwrites the server copy using its current revision and keeps revision keys consistent', async () => {
    window.localStorage.setItem('kinsen-assets-revision', '2')
    window.localStorage.setItem('kinsen-assets-dirty', '1')
    vi.spyOn(BudgetApiClient.prototype, 'getAssets').mockResolvedValue({ revision: 7, data: { ...data, assets: [], assetEntries: [], liabilities: [{ id: 'stale-loan' } as never], liabilityEntries: [] } })
    const put = vi.spyOn(BudgetApiClient.prototype, 'putAssets').mockResolvedValue({ revision: 8 })
    await useAssetStore.getState().replaceAll(data)
    expect(put).toHaveBeenCalledTimes(1)
    expect(put).toHaveBeenCalledWith(data, 7)
    expect((await budgetRepository.getAssetData()).assets.map(item => item.id)).toEqual(['bank'])
    expect((await budgetRepository.getAssetData()).liabilities).toEqual([])
    expect(useAssetStore.getState().data).toEqual(data)
    expect(window.localStorage.getItem('kinsen-assets-revision')).toBe('8')
    expect(window.localStorage.getItem('kinsen-assets-dirty')).toBeNull()
  })

  it('throws and leaves local data untouched when the server write fails', async () => {
    vi.spyOn(BudgetApiClient.prototype, 'getAssets').mockResolvedValue({ revision: 1, data: null })
    vi.spyOn(BudgetApiClient.prototype, 'putAssets').mockRejectedValue(new Error('server down'))
    await expect(useAssetStore.getState().replaceAll(data)).rejects.toThrow('server down')
    expect((await budgetRepository.getAssetData()).assets).toEqual([])
  })

  it('retries once against the fresh revision after a 409', async () => {
    const { BudgetApiError } = await import('../../infrastructure/api/budget-api-client')
    const get = vi.spyOn(BudgetApiClient.prototype, 'getAssets').mockResolvedValueOnce({ revision: 3, data: null }).mockResolvedValueOnce({ revision: 4, data: null })
    const put = vi.spyOn(BudgetApiClient.prototype, 'putAssets').mockRejectedValueOnce(new BudgetApiError(409, 'CONFLICT', 'stale')).mockResolvedValueOnce({ revision: 5 })
    await useAssetStore.getState().replaceAll(data)
    expect(get).toHaveBeenCalledTimes(2)
    expect(put.mock.calls.map(call => call[1])).toEqual([3, 4])
  })
})

describe('asset sync against an emptied server', () => {
  const local = {
    assets: [{ id: 'old', name: 'Old', type: 'BANK_ACCOUNT', institution: 'BCA', nativeCurrency: 'IDR', balanceMode: 'LEDGER', createdAt: '2024-01-01' } as AssetAccount],
    assetEntries: [{ id: 'old-open', assetId: 'old', date: '2024-01-01', kind: 'OPENING_BALANCE' as const, amountMinor: 100 }],
    valuations: [], liabilities: [], liabilityEntries: [],
  }
  beforeEach(async () => {
    window.localStorage.clear()
    await budgetRepository.replaceAssetData(local)
  })
  afterEach(() => window.localStorage.clear())

  it('uploads existing local data to a brand-new server (revision 0), as before', async () => {
    vi.spyOn(BudgetApiClient.prototype, 'getAssets').mockResolvedValue({ revision: 0, data: null })
    const put = vi.spyOn(BudgetApiClient.prototype, 'putAssets').mockResolvedValue({ revision: 1 })
    await useAssetStore.getState().initialize()
    expect(put).toHaveBeenCalledWith(local, 0)
    expect((await budgetRepository.getAssetData()).assets).toHaveLength(1)
  })

  it('adopts a reset server (revision > 0, no data) on a clean device instead of uploading its old copy', async () => {
    window.localStorage.setItem('kinsen-assets-revision', '3')
    vi.spyOn(BudgetApiClient.prototype, 'getAssets').mockResolvedValue({ revision: 5, data: null })
    const put = vi.spyOn(BudgetApiClient.prototype, 'putAssets').mockResolvedValue({ revision: 6 })
    await useAssetStore.getState().initialize()
    expect(put).not.toHaveBeenCalled()
    expect((await budgetRepository.getAssetData()).assets).toEqual([])
    expect(useAssetStore.getState().data.assets).toEqual([])
    expect(window.localStorage.getItem('kinsen-assets-revision')).toBe('5')
    expect(window.localStorage.getItem('kinsen-assets-dirty')).toBeNull()
  })

  it('keeps the existing behaviour for a dirty device: its edits are uploaded', async () => {
    window.localStorage.setItem('kinsen-assets-revision', '3')
    window.localStorage.setItem('kinsen-assets-dirty', '1')
    vi.spyOn(BudgetApiClient.prototype, 'getAssets').mockResolvedValue({ revision: 5, data: null })
    const put = vi.spyOn(BudgetApiClient.prototype, 'putAssets').mockResolvedValue({ revision: 6 })
    await useAssetStore.getState().initialize()
    expect(put).toHaveBeenCalledWith(local, 5)
    expect((await budgetRepository.getAssetData()).assets).toHaveLength(1)
  })
})

describe('cross-device sync', () => {
  it('uploads the asset data after an expense linked to an account, and re-syncs when the app returns to the foreground', async () => {
    const getAssets = vi.spyOn(BudgetApiClient.prototype, 'getAssets').mockResolvedValue({ data: null, revision: 0 })
    const putAssets = vi.spyOn(BudgetApiClient.prototype, 'putAssets').mockResolvedValue({ revision: 1 })
    await seed(holding('gold'))
    vi.spyOn(BudgetApiClient.prototype, 'getGoldPrices').mockRejectedValue(new Error('offline'))
    await useAssetStore.getState().initialize()
    await vi.waitFor(() => expect(putAssets).toHaveBeenCalled())
    putAssets.mockClear()
    getAssets.mockClear()

    // Another device emptied the accounts; foregrounding adopts that copy without a reload.
    const emptied = { assets: [], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] }
    getAssets.mockResolvedValue({ data: emptied, revision: 5 })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(useAssetStore.getState().data.assets).toHaveLength(0))
    await vi.waitFor(() => expect(isAssetSyncInFlight()).toBe(false))

    // A change made outside the store (a linked expense) is uploaded, not just re-read.
    await budgetRepository.createAsset(holding('local'), { valuation: createGoldValuation(holding('local'), response('logammulia').quotes[0]!, today, 1, 'local-open') })
    getAssets.mockResolvedValue({ data: emptied, revision: 5 })
    putAssets.mockClear()
    await useAssetStore.getState().refreshAndSync()
    expect(putAssets).toHaveBeenCalledTimes(1)
    expect(putAssets.mock.calls[0]![0].assets.map((asset: AssetAccount) => asset.id)).toEqual(['local'])
  })
})
