import { useEffect, useRef } from 'react'
import { useBudgetStore } from '../../shared/state/budget-store'
import { useSettingsStore } from '../../shared/state/settings-store'
import { localNotifiedStorage, markNotified, selectNewReminders, showReminderNotification } from './reminder-notifications'
import { useAttentionItems } from './useAttentionItems'

const maxPerRun = 3

/** Shows browser notifications for new reminders whenever Kinsen is opened or returned to. Renders nothing. */
export function ReminderNotifier() {
  const enabled = useSettingsStore((state) => state.notificationsEnabled)
  const setEnabled = useSettingsStore((state) => state.setNotificationsEnabled)
  const today = useBudgetStore((state) => state.overview?.today)
  const items = useAttentionItems()
  const inFlight = useRef(new Set<string>())

  useEffect(() => {
    if (!enabled) return
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      // Revoked in the browser: forget the opt-in so re-granting later doesn't silently resume.
      setEnabled(false)
      return
    }
    if (!today || items.length === 0) return
    const fresh = selectNewReminders(items, localNotifiedStorage, today).filter((item) => !inFlight.current.has(item.id)).slice(0, maxPerRun)
    if (fresh.length === 0) return
    for (const item of fresh) inFlight.current.add(item.id)
    void Promise.all(fresh.map(async (item) => ((await showReminderNotification(item)) ? item : null))).then((results) => {
      for (const item of fresh) inFlight.current.delete(item.id)
      markNotified(results.filter((item) => item !== null), localNotifiedStorage, today)
    })
  }, [enabled, today, items, setEnabled])

  return null
}
