import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSampleSnapshot, parseBackup, type AssetData, type Subscription, type TokenObservation } from '@kinsen/budget-domain'
import { BudgetApiClient } from '../../infrastructure/api/budget-api-client'
import { budgetRepository as apiRepository } from '../../infrastructure/repositories/api-budget-repository'
import { budgetRepository as dexieRepository } from '../../infrastructure/repositories/dexie-budget-repository'
import { useAssetStore } from '../../shared/state/asset-store'
import { useBudgetStore } from '../../shared/state/budget-store'
import { useElectricityStore } from '../../shared/state/electricity-store'
import { defaultPreferences, useSettingsStore } from '../../shared/state/settings-store'
import { applyBackup, sameBackupData, backupFilename, backupRestoreProblem, canRestore, preferencesForRestore, restoreSizeProblem, RestoreRefusedError, collectBackup, downloadBackup, lastBackupStorageKey, safetyBackupFilename } from './backup-service'
import { readSubscriptions, subscriptionStorageKey } from '../subscriptions/subscription-storage'

const today = '2026-12-03'
const reading = (id: string, date: string, sequence: number, remainingMilliKwh: number): TokenObservation =>
  ({ id, date, sequence, remainingMilliKwh, refillMilliKwh: null, refillCostIdr: null, refillSource: 'none' })
const subscription: Subscription = {
  id: 'netflix', name: 'Netflix', providerId: 'netflix', plan: 'Standard', notes: '', status: 'ACTIVE', reminderDays: 3,
  segments: [{ id: 'initial', categoryId: 'subscriptions', dueDate: '2026-12-15', cadence: 'MONTHLY', grossAmountIdr: 120_000, myShareIdr: 120_000 }],
}
const emptyAssets: AssetData = { assets: [], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] }

const realElectricityReplaceAll = useElectricityStore.getState().replaceAll

beforeEach(async () => {
  window.localStorage.clear()
  // The PLN server write has its own tests in electricity-store.test.ts; here it only writes locally.
  useElectricityStore.setState({ replaceAll: async (items) => { await dexieRepository.replaceAll(items) } })
  await dexieRepository.clearAccountData()
  useSettingsStore.setState({ ...defaultPreferences, persistenceStatus: 'saved' })
  vi.spyOn(apiRepository, 'getSnapshot').mockResolvedValue(createSampleSnapshot(today))
  // Subscriptions and preferences sync through the API; their engine has its own tests in document-sync.test.ts.
  vi.spyOn(BudgetApiClient.prototype, 'getDocument').mockResolvedValue({ revision: 0, data: null })
  vi.spyOn(BudgetApiClient.prototype, 'putDocument').mockResolvedValue({ revision: 1 })
})
afterEach(() => { useElectricityStore.setState({ replaceAll: realElectricityReplaceAll }); vi.restoreAllMocks(); window.localStorage.clear(); useSettingsStore.setState({ ...defaultPreferences, persistenceStatus: 'saved' }) })

describe('collectBackup', () => {
  it('includes all five parts and leaves out bank-email config, notified ids and nav state', async () => {
    await dexieRepository.replaceAll([reading('e1', '2026-11-01', 0, 50_000)])
    window.localStorage.setItem(subscriptionStorageKey, JSON.stringify([subscription]))
    window.localStorage.setItem('kinsen-bca-email-config', JSON.stringify({ address: 'me@gmail.com' }))
    window.localStorage.setItem('kinsen-notified-reminders', JSON.stringify(['a']))
    window.localStorage.setItem('kinsen-shell-nav-pane', 'open')
    useSettingsStore.getState().setColorMode('dark')

    const backup = await collectBackup(new Date('2026-12-03T10:00:00Z'))
    expect(backup.budget.transactions.length).toBeGreaterThan(0)
    expect('subscriptions' in backup.budget).toBe(false)
    expect(backup.assets).toEqual(emptyAssets)
    expect(backup.electricity.map((item) => item.id)).toEqual(['e1'])
    expect(backup.subscriptions).toEqual([subscription])
    expect(backup.preferences.colorMode).toBe('dark')
    expect(Object.keys(backup.preferences).sort()).toEqual(Object.keys(defaultPreferences).sort())
    const text = JSON.stringify(backup)
    expect(text).not.toContain('me@gmail.com')
    expect(text).not.toContain('kinsen-notified')
    expect(text).not.toContain('persistenceStatus')
  })
})

describe('filenames and download', () => {
  it('uses the local date', () => {
    expect(backupFilename('kinsen-backup', new Date(2026, 11, 3, 23, 59))).toBe('kinsen-backup-2026-12-03.json')
    expect(safetyBackupFilename(new Date(2026, 0, 2, 3, 4, 5))).toBe('kinsen-before-restore-2026-01-02-030405.json')
  })

  it('downloads through an object URL, revokes it and remembers the time', async () => {
    const create = vi.fn(() => 'blob:x'); const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const backup = await collectBackup()
    vi.useFakeTimers()
    downloadBackup(backup, 'x.json')
    vi.advanceTimersByTime(1500)
    expect(revoke).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60_000)
    vi.useRealTimers()
    expect(create).toHaveBeenCalledTimes(1)
    expect(click).toHaveBeenCalledTimes(1)
    expect(revoke).toHaveBeenCalledWith('blob:x')
    expect(Number.isNaN(Date.parse(window.localStorage.getItem(lastBackupStorageKey) ?? ''))).toBe(false)
  })
})

describe('applyBackup round trip', () => {
  it('restores readings, subscriptions and preferences exactly, in order, then reloads', async () => {
    await dexieRepository.replaceAll([reading('e1', '2026-11-01', 0, 50_000), reading('e2', '2026-11-10', 0, 40_000)])
    window.localStorage.setItem(subscriptionStorageKey, JSON.stringify([subscription]))
    useSettingsStore.getState().setColorMode('dark')
    useSettingsStore.getState().setThemeColor('ocean')
    useSettingsStore.getState().setMobileNavIds(['assets', 'overview'])
    const collected = await collectBackup()
    const parsed = parseBackup(JSON.stringify(collected), today)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    // Diverge, then restore.
    await dexieRepository.replaceAll([reading('zzz', '2026-12-01', 0, 1)])
    window.localStorage.setItem(subscriptionStorageKey, '[]')
    useSettingsStore.getState().replacePreferences({ colorMode: 'light', themeColor: 'rose' })

    const order: string[] = []
    vi.spyOn(apiRepository, 'replaceAccountBudget').mockImplementation(async () => { order.push('budget') })
    const replaceAll = vi.fn(async () => { order.push('assets') })
    useAssetStore.setState({ replaceAll })
    const reload = vi.fn(() => { order.push('reload') })
    await applyBackup(parsed.backup, { reload })

    expect(order).toEqual(['budget', 'assets', 'reload'])
    expect(apiRepository.replaceAccountBudget).toHaveBeenCalledWith(parsed.backup.budget)
    expect(replaceAll).toHaveBeenCalledWith(parsed.backup.assets)
    expect(await dexieRepository.getObservations()).toEqual(collected.electricity)
    expect(readSubscriptions()).toEqual([subscription])
    // The restore overwrites the server's copy too, so other devices pick it up.
    expect(BudgetApiClient.prototype.putDocument).toHaveBeenCalledWith('subscriptions', [subscription], 0)
    const restored = useSettingsStore.getState()
    expect(restored.colorMode).toBe('dark')
    expect(restored.themeColor).toBe('ocean')
    expect(restored.mobileNavIds).toEqual(['assets', 'overview'])
    expect(JSON.parse(window.localStorage.getItem('kinsen-preferences') ?? '{}')).toMatchObject({ colorMode: 'dark', themeColor: 'ocean' })
  })

  it('names the failing step and does not reload', async () => {
    const parsed = parseBackup(JSON.stringify(await collectBackup()), today)
    if (!parsed.ok) throw new Error('expected ok')
    vi.spyOn(apiRepository, 'replaceAccountBudget').mockResolvedValue(undefined)
    useAssetStore.setState({ replaceAll: vi.fn().mockRejectedValue(new Error('server down')) })
    const reload = vi.fn()
    await expect(applyBackup(parsed.backup, { reload })).rejects.toThrow(/your assets failed: server down/i)
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('canRestore', () => {
  afterEach(() => { useBudgetStore.setState({ syncStatus: 'LOCAL', saving: false }); vi.restoreAllMocks() })

  it('allows only when online, SYNCED and not saving', () => {
    useBudgetStore.setState({ syncStatus: 'SYNCED', saving: false })
    expect(canRestore()).toEqual({ ok: true })
    useBudgetStore.setState({ syncStatus: 'PENDING' })
    expect(canRestore().reason).toMatch(/waiting to be sent/)
    const reasons = new Set<string>()
    for (const status of ['ERROR', 'LOCAL', 'PENDING', 'NEEDS_DECISION', 'ACCOUNT_MISMATCH'] as const) {
      useBudgetStore.setState({ syncStatus: status })
      reasons.add(canRestore().reason ?? '')
    }
    expect(reasons.size).toBe(5)
    expect([...reasons].some((reason) => /^wait/i.test(reason))).toBe(false)
    useBudgetStore.setState({ syncStatus: 'ACCOUNT_MISMATCH' })
    expect(canRestore().ok).toBe(false)
    useBudgetStore.setState({ syncStatus: 'NEEDS_DECISION' })
    expect(canRestore().ok).toBe(false)
    useBudgetStore.setState({ syncStatus: 'SYNCED', saving: true })
    expect(canRestore().ok).toBe(false)
    useBudgetStore.setState({ saving: false })
    window.localStorage.setItem('kinsen-assets-dirty', '1')
    expect(canRestore().reason).toBe('Your asset changes haven’t synced yet. Wait for sync, then try again.')
    window.localStorage.removeItem('kinsen-assets-dirty')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(canRestore().reason).toMatch(/offline/i)
  })
})

describe('restore safety', () => {
  async function parsedBackup() {
    const parsed = parseBackup(JSON.stringify(await collectBackup()), today)
    if (!parsed.ok) throw new Error('expected ok')
    return parsed.backup
  }

  it('retries successfully after a failed step 2, re-running every step from the start', async () => {
    const backup = await parsedBackup()
    const budget = vi.spyOn(apiRepository, 'replaceAccountBudget').mockResolvedValue(undefined)
    const replaceAll = vi.fn().mockRejectedValueOnce(new Error('server down')).mockResolvedValue(undefined)
    useAssetStore.setState({ replaceAll })
    const reload = vi.fn()
    await expect(applyBackup(backup, { reload })).rejects.toMatchObject({ step: 'your assets' })
    expect(reload).not.toHaveBeenCalled()
    await applyBackup(backup, { reload })
    expect(budget).toHaveBeenCalledTimes(2)
    expect(replaceAll).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('refuses a backup whose budget or assets exceed the upload limit before touching anything', async () => {
    const backup = await parsedBackup()
    const huge = { ...backup, budget: { ...backup.budget, transactions: [{ ...backup.budget.transactions[0]!, description: 'x'.repeat(4 * 1024 * 1024) }] } }
    expect(restoreSizeProblem(huge)).toMatch(/budget.*too large/i)
    expect(restoreSizeProblem({ ...backup, assets: { ...backup.assets, assets: [{ id: 'x'.repeat(4 * 1024 * 1024) } as never] } })).toMatch(/assets.*too large/i)
    expect(restoreSizeProblem(backup)).toBeNull()
    const budget = vi.spyOn(apiRepository, 'replaceAccountBudget').mockResolvedValue(undefined)
    await expect(applyBackup(huge, { reload: vi.fn() })).rejects.toBeInstanceOf(RestoreRefusedError)
    expect(budget).not.toHaveBeenCalled()
  })

  it('reports a backup that would not restore (subscription with a missing category)', async () => {
    const good = await parsedBackup()
    expect(backupRestoreProblem(good)).toBeNull()
    const bad = { ...good, subscriptions: [{ ...subscription, segments: [{ ...subscription.segments[0]!, categoryId: 'gone' }] }] }
    expect(backupRestoreProblem(bad)).toMatch(/invalid/i)
  })

  it('forces notifications off and drops a default account missing from the restored assets', async () => {
    const backup = await parsedBackup()
    const prefs = preferencesForRestore({ ...backup, preferences: { colorMode: 'dark', notificationsEnabled: true, defaultPaidFromAssetId: 'ghost' } })
    expect(prefs).toMatchObject({ colorMode: 'dark', notificationsEnabled: false, defaultPaidFromAssetId: null })
    const withAccount = { ...backup, assets: { ...backup.assets, assets: [{ id: 'bank' } as never] }, preferences: { defaultPaidFromAssetId: 'bank' } }
    expect(preferencesForRestore(withAccount).defaultPaidFromAssetId).toBe('bank')
  })

  it('refuses a backup the server would reject before any step runs', async () => {
    const backup = await parsedBackup()
    const bad = { ...backup, budget: { ...backup.budget, categories: backup.budget.categories.map((category, index) => index === 0 ? { ...category, name: 'x'.repeat(41) } : category) } }
    expect(backupRestoreProblem(bad)).toMatch(/1 to 40/)
    const budget = vi.spyOn(apiRepository, 'replaceAccountBudget').mockResolvedValue(undefined)
    await expect(applyBackup(bad, { reload: vi.fn() })).rejects.toThrow(/Nothing was changed/)
    expect(budget).not.toHaveBeenCalled()
  })

  it('refuses subscription-linked transactions with a clear message', async () => {
    const backup = await parsedBackup()
    const linked = { ...backup, budget: { ...backup.budget, transactions: backup.budget.transactions.map((t, i) => i === 0 ? { ...t, plannedExpenseId: 'subscription:netflix:initial', plannedOccurrenceDate: '2026-12-15' } : t) } }
    expect(backupRestoreProblem(linked)).toMatch(/linked to subscription payments, which the server cannot store yet/)
    await expect(applyBackup(linked, { reload: vi.fn() })).rejects.toBeInstanceOf(RestoreRefusedError)
  })

  it('compares backup data while ignoring the export time', async () => {
    const a = await collectBackup(new Date('2026-12-03T10:00:00Z'))
    const b = await collectBackup(new Date('2026-12-03T11:00:00Z'))
    expect(sameBackupData(a, b)).toBe(true)
    expect(sameBackupData(a, { ...b, subscriptions: [subscription] })).toBe(false)
  })
})
