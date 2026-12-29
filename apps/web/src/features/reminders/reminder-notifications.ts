import type { AttentionItem } from '@kinsen/budget-domain'
import { scopedStorageName } from '../../shared/storage-scope'

export const notifiedStorageKey = scopedStorageName('kinsen-notified-reminders')
const retentionDays = 14

/** Injected so tests (and private-mode browsers) never depend on real localStorage. */
export interface NotifiedStorage {
  get(): Record<string, string>
  set(value: Record<string, string>): void
}

export const localNotifiedStorage: NotifiedStorage = {
  get() {
    try {
      const parsed: unknown = JSON.parse(window.localStorage.getItem(notifiedStorageKey) ?? '{}')
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
      return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    } catch {
      return {}
    }
  },
  set(value) {
    try {
      window.localStorage.setItem(notifiedStorageKey, JSON.stringify(value))
    } catch {
      // Private mode or full storage: no dedupe memory, nothing else breaks.
    }
  },
}

function dayNumber(date: string): number {
  const [year, month, day] = date.split('-').map(Number)
  return Math.floor(Date.UTC(year!, month! - 1, day!) / 86_400_000)
}

function prune(record: Record<string, string>, today: string): Record<string, string> {
  const cutoff = dayNumber(today) - retentionDays
  return Object.fromEntries(Object.entries(record).filter(([, date]) => !Number.isNaN(dayNumber(date)) && dayNumber(date) >= cutoff))
}

const overdueBackoffDays = 3

function isOverdue(item: AttentionItem): boolean {
  return item.id.endsWith(':overdue')
}

/** Items due a notification on `today`: once per day, except overdue items which repeat every 3 days. Also drops entries older than 14 days. */
export function selectNewReminders(items: readonly AttentionItem[], storage: NotifiedStorage, today: string): AttentionItem[] {
  const record = storage.get()
  const pruned = prune(record, today)
  if (Object.keys(pruned).length !== Object.keys(record).length) storage.set(pruned)
  return items.filter((item) => {
    const last = pruned[item.id]
    if (last === undefined) return true
    const elapsed = dayNumber(today) - dayNumber(last)
    return isOverdue(item) ? elapsed >= overdueBackoffDays : elapsed !== 0
  })
}

export function markNotified(items: readonly AttentionItem[], storage: NotifiedStorage, today: string): void {
  if (items.length === 0) return
  const record = prune(storage.get(), today)
  for (const item of items) record[item.id] = today
  storage.set(record)
}

const registrationTimeoutMs = 1500

/** Shows one notification, preferring the service worker so it works when installed. Resolves true when something was shown; never throws. */
export async function showReminderNotification(item: AttentionItem): Promise<boolean> {
  const options = { body: item.detail, tag: item.id, icon: '/pwa-192x192.png', data: { href: item.href } }
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      // getRegistration never hangs on "no worker" the way `ready` does, but guard against a slow one anyway.
      const registration = await Promise.race([
        navigator.serviceWorker.getRegistration(),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), registrationTimeoutMs)),
      ])
      if (registration) {
        await registration.showNotification(item.title, options)
        return true
      }
    }
  } catch {
    // Fall through to the page-level Notification.
  }
  try {
    new Notification(item.title, options)
    return true
  } catch {
    // Unsupported or blocked: reminders simply stay on the Overview.
    return false
  }
}
