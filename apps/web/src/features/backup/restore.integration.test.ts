import 'fake-indexeddb/auto'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBackup, createSampleSnapshot, parseBackup, type AssetData, type BudgetSnapshot, type KinsenBackup, type Subscription, type TokenObservation } from '@kinsen/budget-domain'
import { budgetRepository as apiRepository } from '../../infrastructure/repositories/api-budget-repository'
import { budgetRepository as dexie } from '../../infrastructure/repositories/dexie-budget-repository'
import { useAssetStore } from '../../shared/state/asset-store'
import { defaultPreferences, preferencesSync, useSettingsStore } from '../../shared/state/settings-store'
import { subscriptionSync, useSubscriptionStore } from '../subscriptions/subscription-store'
import { readSubscriptions, subscriptionStorageKey } from '../subscriptions/subscription-storage'
import { applyBackup } from './backup-service'

// Real API app (in-memory SQLite) behind a real HTTP server, real repositories and stores, fake-indexeddb. The API sources live in another
// workspace package, so they are loaded by path; the suite skips if that (or node:sqlite) is unavailable.
const apiRoot = new URL('../../../../api/src/', import.meta.url).pathname
async function loadApi() {
  const [{ createApiApp }, { openDatabase }, { SqliteBudgetRepository }] = await Promise.all([
    import(/* @vite-ignore */ `${apiRoot}/http/app.ts`),
    import(/* @vite-ignore */ `${apiRoot}/db/database.ts`),
    import(/* @vite-ignore */ `${apiRoot}/repositories/sqlite-budget-repository.ts`),
  ])
  return { createApiApp, openDatabase, SqliteBudgetRepository } as { createApiApp: (...args: unknown[]) => unknown; openDatabase: (location: string) => { close(): void }; SqliteBudgetRepository: new (database: unknown) => unknown }
}
const api = await loadApi().catch((error) => { console.error(error); return null })
const realFetch = globalThis.fetch
const today = '2026-12-03'

let server: Server
let base: string
let database: { close(): void }
let failAssetPut = 0

const json = async (path: string, init: RequestInit = {}) => {
  const response = await realFetch(`${base}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...init.headers }, body: init.body })
  return { status: response.status, body: await response.json().catch(() => null) as any }
}
const getBudget = async () => (await json('/api/budget')).body as { snapshot: BudgetSnapshot; dataGeneration: number }
const getAssets = async () => (await json('/api/assets')).body as { revision: number; data: AssetData | null }
const ids = (items: Array<{ id: string }>) => items.map((item) => item.id).sort()

const bank = (id: string, name: string): AssetData => ({
  assets: [{ id, name, type: 'BANK_ACCOUNT', institution: name, nativeCurrency: 'IDR', balanceMode: 'LEDGER', createdAt: '2024-01-01' }],
  assetEntries: [{ id: `${id}-open`, assetId: id, date: '2024-01-01', kind: 'OPENING_BALANCE', amountMinor: 1_000 }],
  valuations: [], liabilities: [], liabilityEntries: [],
})
const noAssets: AssetData = { assets: [], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] }
const reading = (id: string, date: string, remaining: number): TokenObservation => ({ id, date, sequence: 0, remainingMilliKwh: remaining, refillMilliKwh: null, refillCostIdr: null, refillSource: 'none' })
const subscription = (id: string, categoryId: string): Subscription => ({
  id, name: id, providerId: id, plan: 'Standard', notes: '', status: 'ACTIVE', reminderDays: 3,
  segments: [{ id: 'initial', categoryId, dueDate: '2026-12-15', cadence: 'MONTHLY', grossAmountIdr: 100_000, myShareIdr: 100_000 }],
})

const budgetX = createSampleSnapshot(today)
const budgetY: BudgetSnapshot = (() => {
  const sample = createSampleSnapshot('2026-11-15')
  const daily = sample.categories.find((category) => category.mode === 'DAILY')!
  return { ...sample, plannedExpenses: [], transactions: [{ id: 'y-tx', description: 'Y only', categoryId: daily.id, amount: 5_000, date: sample.period!.startDate }] }
})()
const subscriptionCategory = budgetY.categories.find((category) => category.mode === 'SCHEDULED')!.id

function backupY(overrides: Partial<Parameters<typeof createBackup>[0]> = {}): KinsenBackup {
  const text = JSON.stringify(createBackup({
    budget: budgetY, assets: bank('y-bank', 'Y bank'), electricity: [reading('y-e1', '2026-11-01', 20_000)],
    subscriptions: [subscription('y-sub', subscriptionCategory)], preferences: { colorMode: 'dark', themeColor: 'ocean' }, ...overrides,
  }, new Date('2026-12-03T10:00:00Z')))
  const parsed = parseBackup(text, today)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.backup
}

/** Dataset X on the server and on this device, in sync. */
async function seedX(assets: AssetData = bank('x-bank', 'X bank')) {
  expect((await json('/api/budget/import', { method: 'POST', headers: { 'x-kinsen-data-generation': '0' }, body: JSON.stringify(budgetX) })).status).toBe(201)
  expect((await json('/api/assets', { method: 'PUT', body: JSON.stringify({ baseRevision: 0, data: assets }) })).status).toBe(200)
  await dexie.adoptRemoteSnapshot(budgetX)
  await dexie.setDataGeneration(0)
  await dexie.replaceAssetData(assets)
  await dexie.replaceAll([reading('x-e1', '2026-10-01', 90_000)])
  window.localStorage.setItem(subscriptionStorageKey, JSON.stringify([subscription('x-sub', 'home')]))
  window.localStorage.setItem('kinsen-assets-revision', String((await getAssets()).revision))
  window.localStorage.removeItem('kinsen-assets-dirty')
  useSettingsStore.getState().replacePreferences({ colorMode: 'light', themeColor: 'rose' })
}

async function expectDeviceAndServerHold(expected: { assets: AssetData; budget: BudgetSnapshot; readings: string[]; subs: string[] }) {
  const serverBudget = (await getBudget()).snapshot
  expect(serverBudget.period?.id).toBe(expected.budget.period!.id)
  expect(ids(serverBudget.transactions)).toEqual(ids(expected.budget.transactions))
  expect(ids(serverBudget.categories)).toEqual(ids(expected.budget.categories))
  expect(ids(serverBudget.plannedExpenses)).toEqual(ids(expected.budget.plannedExpenses))
  const deviceBudget = await dexie.getSnapshot()
  expect(ids(deviceBudget.transactions)).toEqual(ids(expected.budget.transactions))
  expect(ids(deviceBudget.plannedExpenses)).toEqual(ids(expected.budget.plannedExpenses))
  expect(await dexie.getAssetData()).toEqual(expected.assets)
  expect(ids(await dexie.getObservations())).toEqual(expected.readings)
  expect(ids(readSubscriptions())).toEqual(expected.subs)
}

describe.skipIf(!api)('restore against the real API app', () => {
  beforeEach(async () => {
    database = api!.openDatabase(':memory:')
    const auth = { middleware: (_q: unknown, _r: unknown, next: () => void) => next(), getUserId: () => 'user_integration' }
    const app = api!.createApiApp(new api!.SqliteBudgetRepository(database), auth) as Parameters<typeof import('node:http').createServer>[1]
    const { createServer } = await import('node:http')
    server = createServer(app)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    failAssetPut = 0
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (failAssetPut > 0 && input === '/api/assets' && init?.method === 'PUT') {
        failAssetPut -= 1
        return new Response(JSON.stringify({ error: { code: 'BOOM', message: 'assets exploded' } }), { status: 500, headers: { 'Content-Type': 'application/json' } })
      }
      return realFetch(`${base}${input}`, init)
    })
    window.localStorage.clear()
    await dexie.clearAccountData()
    await dexie.setDataGeneration(0)
    useSettingsStore.setState({ ...defaultPreferences, persistenceStatus: 'saved' })
    useAssetStore.setState({ status: 'idle' })
    // Bring the shared client's generation in line with the fresh server.
    await (apiRepository as unknown as { api: { getSnapshot(): Promise<unknown> } }).api.getSnapshot()
  })
  afterEach(async () => {
    vi.unstubAllGlobals()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    database.close()
    window.localStorage.clear()
  })

  const expectedY = { assets: bank('y-bank', 'Y bank'), budget: budgetY, readings: ['y-e1'], subs: ['y-sub'] }

  it('replaces everything with dataset Y, leaves nothing behind, and a normal sync then changes nothing', async () => {
    await seedX()
    const before = (await getAssets()).revision
    const reload = vi.fn()
    await applyBackup(backupY(), { reload })

    expect(reload).toHaveBeenCalledTimes(1)
    await expectDeviceAndServerHold(expectedY)
    const afterAssets = await getAssets()
    expect(afterAssets.data).toEqual(bank('y-bank', 'Y bank'))
    expect(afterAssets.revision).toBeGreaterThan(before)
    expect(await dexie.getPendingOperations()).toHaveLength(0)
    expect(await dexie.getParkedOperations()).toHaveLength(0)
    expect(apiRepository.getSyncStatus()).toBe('SYNCED')
    expect(useSettingsStore.getState().colorMode).toBe('dark')
    expect(JSON.parse(window.localStorage.getItem('kinsen-preferences') ?? '{}')).toMatchObject({ colorMode: 'dark', themeColor: 'ocean' })

    // The restore reached the server's subscriptions too, so another device would see them.
    expect(ids((await json('/api/sync/subscriptions')).body.data)).toEqual(['y-sub'])

    // A following normal sync (budget + assets) changes nothing.
    await apiRepository.seedIfEmpty(budgetY)
    await vi.waitFor(() => expect(apiRepository.getSyncStatus()).toBe('SYNCED'))
    await useAssetStore.getState().initialize()
    await expectDeviceAndServerHold(expectedY)
    expect(await getAssets()).toEqual(afterAssets)
    expect(await dexie.getPendingOperations()).toHaveLength(0)
  })

  it('shows one device’s subscriptions and preferences on another, and an account reset empties only the subscriptions', async () => {
    // Device A.
    useSubscriptionStore.getState().save([subscription('netflix', 'home')])
    useSettingsStore.getState().setThemeColor('ocean')
    await vi.waitFor(async () => {
      expect(ids((await json('/api/sync/subscriptions')).body.data ?? [])).toEqual(['netflix'])
      expect((await json('/api/sync/preferences')).body.data?.themeColor).toBe('ocean')
    })
    await vi.waitFor(() => expect(subscriptionSync.hasUnsyncedChanges() || subscriptionSync.isSyncing() || preferencesSync.isSyncing()).toBe(false))

    // Device B: nothing stored yet.
    window.localStorage.clear()
    useSubscriptionStore.setState({ subscriptions: [] })
    useSettingsStore.setState({ ...defaultPreferences, persistenceStatus: 'saved' })
    await Promise.all([subscriptionSync.sync(), preferencesSync.sync()])
    expect(ids(useSubscriptionStore.getState().subscriptions)).toEqual(['netflix'])
    expect(ids(readSubscriptions())).toEqual(['netflix'])
    expect(useSettingsStore.getState().themeColor).toBe('ocean')

    // The account is reset from device A: B drops the subscriptions on its next sync and keeps its appearance.
    const generation = (await getBudget()).dataGeneration
    expect((await json('/api/account/data', { method: 'DELETE', headers: { 'x-kinsen-data-generation': String(generation) } })).status).toBe(200)
    await subscriptionSync.sync()
    expect(useSubscriptionStore.getState().subscriptions).toEqual([])
    expect(readSubscriptions()).toEqual([])
    await preferencesSync.sync()
    expect(useSettingsStore.getState().themeColor).toBe('ocean')
  })

  it('converges when a later step fails after the budget was already replaced', async () => {
    await seedX()
    const backup = backupY()
    failAssetPut = 1
    await expect(applyBackup(backup, { reload: vi.fn() })).rejects.toMatchObject({ step: 'your assets' })
    expect(ids((await getBudget()).snapshot.transactions)).toEqual(['y-tx'])

    const reload = vi.fn()
    await applyBackup(backup, { reload })
    expect(reload).toHaveBeenCalledTimes(1)
    await expectDeviceAndServerHold(expectedY)
    expect((await getAssets()).data).toEqual(bank('y-bank', 'Y bank'))
    expect(await dexie.getPendingOperations()).toHaveLength(0)
  })

  it('refuses server-incompatible backups before changing anything', async () => {
    await seedX()
    const serverBefore = { budget: await getBudget(), assets: await getAssets() }
    const deviceBefore = { snapshot: await dexie.getSnapshot(), assets: await dexie.getAssetData(), readings: await dexie.getObservations(), subs: readSubscriptions() }
    const longName = { ...budgetY, categories: budgetY.categories.map((category, index) => index === 0 ? { ...category, name: 'n'.repeat(41) } : category) }
    const linked = { ...budgetY, transactions: [{ ...budgetY.transactions[0]!, plannedExpenseId: 'subscription:y-sub:initial', plannedOccurrenceDate: '2026-12-15' }] }
    for (const budget of [longName, linked]) {
      const bad = createBackup({ budget, assets: bank('y-bank', 'Y bank'), electricity: [], subscriptions: [], preferences: {} })
      await expect(applyBackup(bad, { reload: vi.fn() })).rejects.toThrow(/Nothing was changed/)
    }
    expect(await getBudget()).toEqual(serverBefore.budget)
    expect(await getAssets()).toEqual(serverBefore.assets)
    expect(await dexie.getSnapshot()).toEqual(deviceBefore.snapshot)
    expect(await dexie.getAssetData()).toEqual(deviceBefore.assets)
    expect(await dexie.getObservations()).toEqual(deviceBefore.readings)
    expect(readSubscriptions()).toEqual(deviceBefore.subs)
  })

  it('recovers when another device reset the server since this one last read the generation', async () => {
    await seedX()
    const generation = (await getBudget()).dataGeneration
    expect((await json('/api/account/data', { method: 'DELETE', headers: { 'x-kinsen-data-generation': String(generation) } })).status).toBe(200)

    await applyBackup(backupY(), { reload: vi.fn() })
    await expectDeviceAndServerHold(expectedY)
    expect((await getAssets()).data).toEqual(bank('y-bank', 'Y bank'))
  })

  it('does not resurrect old assets from a clean second device after restoring with no assets', async () => {
    await seedX()
    const revisionBefore = Number(window.localStorage.getItem('kinsen-assets-revision'))
    await applyBackup(backupY({ assets: noAssets }), { reload: vi.fn() })
    const emptied = await getAssets()
    expect(emptied.data).toBeNull()
    expect(emptied.revision).toBeGreaterThan(revisionBefore)

    // The "second device": clean (synced earlier, no unsynced edits) and still holding X.
    await dexie.replaceAssetData(bank('x-bank', 'X bank'))
    window.localStorage.setItem('kinsen-assets-revision', String(revisionBefore))
    window.localStorage.removeItem('kinsen-assets-dirty')
    useAssetStore.setState({ status: 'idle' })
    await useAssetStore.getState().initialize()

    expect(await getAssets()).toEqual(emptied)
    expect((await dexie.getAssetData()).assets).toEqual([])
    expect(useAssetStore.getState().data.assets).toEqual([])
  })
})
