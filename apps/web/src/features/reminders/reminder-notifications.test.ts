import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AttentionItem } from '@kinsen/budget-domain'
import { markNotified, selectNewReminders, showReminderNotification, type NotifiedStorage } from './reminder-notifications'

const item = (id: string): AttentionItem => ({ id, kind: 'commitment', level: 'soon', title: `T ${id}`, detail: `D ${id}`, dueDate: null, amount: null, href: '/commitments' })
function fakeStorage(initial: Record<string, string> = {}): NotifiedStorage & { value: Record<string, string> } {
  const box = { value: initial, get: () => box.value, set: (v: Record<string, string>) => { box.value = v } }
  return box
}

afterEach(() => { vi.unstubAllGlobals() })

describe('selectNewReminders', () => {
  it('returns every item the first time and none once marked, on the same day', () => {
    const storage = fakeStorage()
    const items = [item('a'), item('b')]
    expect(selectNewReminders(items, storage, '2026-12-10')).toEqual(items)
    markNotified([items[0]!], storage, '2026-12-10')
    expect(selectNewReminders(items, storage, '2026-12-10')).toEqual([items[1]])
  })

  it('notifies again on a later day', () => {
    const storage = fakeStorage()
    markNotified([item('a')], storage, '2026-12-10')
    expect(selectNewReminders([item('a')], storage, '2026-12-11')).toHaveLength(1)
  })

  it('prunes entries older than 14 days', () => {
    const storage = fakeStorage({ old: '2026-11-20', edge: '2026-11-26', recent: '2026-12-09' })
    selectNewReminders([], storage, '2026-12-10')
    expect(storage.value).toEqual({ edge: '2026-11-26', recent: '2026-12-09' })
  })
})

describe('overdue back-off', () => {
  const overdue = item('commitment:rent:overdue')
  it('re-notifies overdue items only every 3 days', () => {
    const storage = fakeStorage()
    expect(selectNewReminders([overdue], storage, '2026-12-10')).toHaveLength(1)
    markNotified([overdue], storage, '2026-12-10')
    expect(selectNewReminders([overdue], storage, '2026-12-10')).toHaveLength(0)
    expect(selectNewReminders([overdue], storage, '2026-12-11')).toHaveLength(0)
    expect(selectNewReminders([overdue], storage, '2026-12-12')).toHaveLength(0)
    expect(selectNewReminders([overdue], storage, '2026-12-13')).toHaveLength(1)
  })
})

describe('showReminderNotification', () => {
  it('uses the service worker registration when available', async () => {
    const showNotification = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: () => Promise.resolve({ showNotification }) } })
    await expect(showReminderNotification(item('a'))).resolves.toBe(true)
    expect(showNotification).toHaveBeenCalledWith('T a', { body: 'D a', tag: 'a', icon: '/pwa-192x192.png', data: { href: '/commitments' } })
  })

  it('falls back to new Notification when no worker is registered', async () => {
    const ctor = vi.fn()
    vi.stubGlobal('Notification', ctor)
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: () => Promise.resolve(undefined) } })
    await expect(showReminderNotification(item('a'))).resolves.toBe(true)
    expect(ctor).toHaveBeenCalledWith('T a', expect.objectContaining({ tag: 'a' }))
  })

  it('falls back when the registration lookup never resolves', async () => {
    vi.useFakeTimers()
    try {
      const ctor = vi.fn()
      vi.stubGlobal('Notification', ctor)
      vi.stubGlobal('navigator', { serviceWorker: { getRegistration: () => new Promise(() => {}) } })
      const shown = showReminderNotification(item('a'))
      await vi.advanceTimersByTimeAsync(1600)
      await expect(shown).resolves.toBe(true)
      expect(ctor).toHaveBeenCalledTimes(1)
    } finally { vi.useRealTimers() }
  })

  it('reports false and never throws when nothing can be shown', async () => {
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('Notification', function Boom() { throw new Error('blocked') })
    await expect(showReminderNotification(item('a'))).resolves.toBe(false)
  })
})
