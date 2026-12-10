import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Subscription } from '@kinsen/budget-domain'
import { BudgetApiClient, BudgetApiError } from '../../infrastructure/api/budget-api-client'
import { readSubscriptions } from '../../features/subscriptions/subscription-storage'
import { subscriptionSync, useSubscriptionStore } from '../../features/subscriptions/subscription-store'
import { defaultPreferences, preferencesSync, useSettingsStore } from '../state/settings-store'

const sub = (id: string, name = id): Subscription => ({
  id, name, providerId: id, plan: 'Standard', notes: '', status: 'ACTIVE', reminderDays: 3,
  segments: [{ id: 'initial', categoryId: 'subscriptions', dueDate: '2026-12-15', cadence: 'MONTHLY', grossAmountIdr: 100_000, myShareIdr: 100_000 }],
})
const revisionKey = (key: string) => `kinsen-sync-${key}-revision`
const dirtyKey = (key: string) => `kinsen-sync-${key}-dirty`

/** A stand-in for the API's document store, so a test can play "another device" by editing it directly. */
function fakeServer(initial: Record<string, { revision: number; data: unknown | null }> = {}) {
  const docs = new Map(Object.entries(initial))
  const get = vi.spyOn(BudgetApiClient.prototype, 'getDocument').mockImplementation(async (key) => docs.get(key) ?? { revision: 0, data: null })
  const put = vi.spyOn(BudgetApiClient.prototype, 'putDocument').mockImplementation(async (key, data, baseRevision) => {
    const current = docs.get(key) ?? { revision: 0, data: null }
    if (current.revision !== baseRevision) throw new BudgetApiError(409, 'SYNC_REVISION_MISMATCH', 'changed')
    docs.set(key, { revision: current.revision + 1, data })
    return { revision: current.revision + 1 }
  })
  return { docs, get, put }
}

beforeEach(() => {
  window.localStorage.clear()
  useSubscriptionStore.setState({ subscriptions: [] })
  useSettingsStore.setState({ ...defaultPreferences, persistenceStatus: 'saved' })
})
afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear() })

describe('subscriptions sync across devices', () => {
  it('uploads this device’s list to a brand-new server and remembers the revision', async () => {
    const server = fakeServer()
    useSubscriptionStore.getState().save([sub('netflix')])
    await subscriptionSync.sync()
    expect(server.docs.get('subscriptions')).toEqual({ revision: 1, data: [sub('netflix')] })
    expect(window.localStorage.getItem(revisionKey('subscriptions'))).toBe('1')
    expect(subscriptionSync.hasUnsyncedChanges()).toBe(false)
  })

  it('shows another device’s subscriptions on a clean device', async () => {
    fakeServer({ subscriptions: { revision: 4, data: [sub('spotify')] } })
    window.localStorage.setItem(revisionKey('subscriptions'), '3')
    await subscriptionSync.sync()
    expect(readSubscriptions().map((item) => item.id)).toEqual(['spotify'])
    expect(useSubscriptionStore.getState().subscriptions.map((item) => item.id)).toEqual(['spotify'])
  })

  it('adopts the server list on a device that never synced and holds nothing', async () => {
    fakeServer({ subscriptions: { revision: 2, data: [sub('icloud')] } })
    await subscriptionSync.sync()
    expect(useSubscriptionStore.getState().subscriptions.map((item) => item.id)).toEqual(['icloud'])
  })

  it('keeps unsent edits and the other device’s additions, then uploads on top of the newer revision', async () => {
    const server = fakeServer({ subscriptions: { revision: 5, data: [sub('spotify'), sub('netflix', 'Netflix (old)')] } })
    window.localStorage.setItem(revisionKey('subscriptions'), '4')
    useSubscriptionStore.getState().save([sub('netflix', 'Netflix (mine)'), sub('youtube')])
    await subscriptionSync.sync()
    const merged = server.docs.get('subscriptions')
    expect(merged?.revision).toBe(6)
    expect((merged?.data as Subscription[]).map((item) => item.name).sort()).toEqual(['Netflix (mine)', 'spotify', 'youtube'])
    expect(subscriptionSync.hasUnsyncedChanges()).toBe(false)
  })

  it('retries when another device uploads between the read and the write', async () => {
    const server = fakeServer()
    // Another device uploads after this one read revision 0 but before this one writes.
    server.put.mockImplementationOnce(async () => { server.docs.set('subscriptions', { revision: 1, data: [sub('other')] }); throw new BudgetApiError(409, 'SYNC_REVISION_MISMATCH', 'changed') })
    useSubscriptionStore.getState().save([sub('mine')])
    await subscriptionSync.sync()
    expect(server.put).toHaveBeenCalledTimes(2)
    expect((server.docs.get('subscriptions')?.data as Subscription[]).map((item) => item.id).sort()).toEqual(['mine', 'other'])
  })

  it('stays dirty while offline and uploads on the next sync', async () => {
    const server = fakeServer()
    server.get.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    useSubscriptionStore.getState().save([sub('netflix')])
    await subscriptionSync.sync()
    expect(subscriptionSync.hasUnsyncedChanges()).toBe(true)
    expect(readSubscriptions()).toHaveLength(1)
    await subscriptionSync.sync()
    expect(subscriptionSync.hasUnsyncedChanges()).toBe(false)
    expect(server.docs.get('subscriptions')?.revision).toBe(1)
  })

  it('leaves everything alone when the server copy is unreadable', async () => {
    const server = fakeServer({ subscriptions: { revision: 3, data: { not: 'a list' } } })
    useSubscriptionStore.getState().save([sub('netflix')])
    await subscriptionSync.sync()
    expect(server.put).not.toHaveBeenCalled()
    expect(readSubscriptions().map((item) => item.id)).toEqual(['netflix'])
  })

  it('empties a clean device when the account was reset elsewhere, but not a device with unsent edits', async () => {
    fakeServer({ subscriptions: { revision: 6, data: null } })
    window.localStorage.setItem(revisionKey('subscriptions'), '5')
    useSubscriptionStore.setState({ subscriptions: [sub('old')] })
    window.localStorage.setItem('kinsen-subscriptions-v1', JSON.stringify([sub('old')]))
    await subscriptionSync.sync()
    expect(readSubscriptions()).toEqual([])
    expect(useSubscriptionStore.getState().subscriptions).toEqual([])

    useSubscriptionStore.getState().save([sub('fresh')])
    const server = fakeServer({ subscriptions: { revision: 7, data: null } })
    await subscriptionSync.sync()
    expect(server.docs.get('subscriptions')?.data).toEqual([sub('fresh')])
  })

  it('reset forgets this device’s list and keeps it forgotten after syncing the emptied server', async () => {
    const server = fakeServer({ subscriptions: { revision: 8, data: null } })
    useSubscriptionStore.getState().save([sub('netflix')])
    window.localStorage.setItem(dirtyKey('subscriptions'), '1')
    await useSubscriptionStore.getState().reset()
    expect(readSubscriptions()).toEqual([])
    expect(server.put).not.toHaveBeenCalled()
    await subscriptionSync.sync()
    expect(readSubscriptions()).toEqual([])
    expect(subscriptionSync.hasUnsyncedChanges()).toBe(false)
  })

  it('restore overwrites the server copy instead of merging deleted subscriptions back', async () => {
    const server = fakeServer({ subscriptions: { revision: 3, data: [sub('deleted-later')] } })
    await useSubscriptionStore.getState().replaceAll([sub('restored')])
    expect(server.docs.get('subscriptions')).toEqual({ revision: 4, data: [sub('restored')] })
    expect(useSubscriptionStore.getState().subscriptions.map((item) => item.id)).toEqual(['restored'])
    await subscriptionSync.sync()
    expect(readSubscriptions().map((item) => item.id)).toEqual(['restored'])
  })
})

describe('preferences sync across devices', () => {
  it('uploads changed preferences, without this browser’s notification switch', async () => {
    const server = fakeServer()
    useSettingsStore.getState().setThemeColor('ocean')
    useSettingsStore.getState().setNotificationsEnabled(true)
    await preferencesSync.sync()
    const uploaded = server.docs.get('preferences')?.data as Record<string, unknown>
    expect(uploaded.themeColor).toBe('ocean')
    expect('notificationsEnabled' in uploaded).toBe(false)
  })

  it('applies another device’s appearance and keeps this browser’s notification choice', async () => {
    fakeServer({ preferences: { revision: 2, data: { ...defaultPreferences, themeColor: 'rose', colorMode: 'dark', mobileNavIds: ['assets', 'overview'] } } })
    useSettingsStore.setState({ notificationsEnabled: true })
    await preferencesSync.sync()
    const state = useSettingsStore.getState()
    expect(state).toMatchObject({ themeColor: 'rose', colorMode: 'dark', mobileNavIds: ['assets', 'overview'], notificationsEnabled: true })
    expect(JSON.parse(window.localStorage.getItem('kinsen-preferences') ?? '{}')).toMatchObject({ themeColor: 'rose', notificationsEnabled: true })
  })

  it('does not let a device with customised, never-synced preferences overwrite an existing account copy', async () => {
    const server = fakeServer({ preferences: { revision: 2, data: { ...defaultPreferences, themeColor: 'rose', noSpendDays: ['2026-12-01'] } } })
    useSettingsStore.getState().setThemeColor('indigo')
    useSettingsStore.getState().markNoSpendDay('2026-12-02')
    window.localStorage.removeItem(revisionKey('preferences'))
    await preferencesSync.sync()
    expect(useSettingsStore.getState().themeColor).toBe('rose')
    // "Nothing spent" days accumulate from both devices.
    expect(useSettingsStore.getState().noSpendDays).toEqual(['2026-12-01', '2026-12-02'])
    expect(server.docs.get('preferences')?.data).toMatchObject({ themeColor: 'rose', noSpendDays: ['2026-12-01', '2026-12-02'] })
  })

  it('keeps unsent edits from a device that already synced once', async () => {
    const server = fakeServer({ preferences: { revision: 3, data: { ...defaultPreferences, themeColor: 'rose', sidebarWidth: 'wide' } } })
    window.localStorage.setItem(revisionKey('preferences'), '2')
    useSettingsStore.getState().setThemeColor('indigo')
    await preferencesSync.sync()
    expect(useSettingsStore.getState().themeColor).toBe('indigo')
    expect(server.docs.get('preferences')).toMatchObject({ revision: 4, data: { themeColor: 'indigo' } })
  })

  it('does not touch the server for a notifications-only change', async () => {
    const server = fakeServer()
    useSettingsStore.getState().setNotificationsEnabled(true)
    await Promise.resolve()
    expect(server.get).not.toHaveBeenCalled()
  })
})
