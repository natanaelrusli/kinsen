import { useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Selector } from '@astryxdesign/core/Selector'
import { Stack } from '@astryxdesign/core/Stack'
import { Heading, Text } from '@astryxdesign/core/Text'
import { Switch } from '@astryxdesign/core/Switch'
import { reminderLeadDayOptions, useSettingsStore, type ReminderLeadDays } from '../../shared/state/settings-store'
import { showReminderNotification } from '../reminders/reminder-notifications'

const leadOptions = reminderLeadDayOptions.map((days) => ({ value: String(days), label: days === 1 ? '1 day' : `${days} days` }))
type Permission = NotificationPermission | 'unsupported'

function currentPermission(): Permission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
}

/** Reminder lead time, the evening nudge and opt-in browser notifications. */
export function ReminderSettings() {
  const leadDays = useSettingsStore((state) => state.reminderLeadDays)
  const setLeadDays = useSettingsStore((state) => state.setReminderLeadDays)
  const eveningNudge = useSettingsStore((state) => state.eveningNudge)
  const setEveningNudge = useSettingsStore((state) => state.setEveningNudge)
  const enabled = useSettingsStore((state) => state.notificationsEnabled)
  const setEnabled = useSettingsStore((state) => state.setNotificationsEnabled)
  const [permission, setPermission] = useState<Permission>(currentPermission)
  const granted = permission === 'granted'

  const toggleNotifications = async (next: boolean) => {
    if (!next) return setEnabled(false)
    if (typeof Notification === 'undefined') return setPermission('unsupported')
    // Must be requested straight from the click so the browser treats it as a user gesture.
    let result: NotificationPermission
    try { result = await Notification.requestPermission() } catch { result = Notification.permission }
    setPermission(result)
    setEnabled(result === 'granted')
  }

  const helper = permission === 'unsupported' ? 'This browser doesn’t support notifications'
    : permission === 'denied' ? 'Blocked in your browser settings'
    : 'Shown when you open Kinsen or return to it. Kinsen can’t wake your phone in the background yet.'

  return (
    <Stack gap={6}>
      <Stack className="settings-group" gap={3}>
        <Heading level={3}>Reminders</Heading>
        <Text>Bills, subscription renewals and PLN token alerts appear on your Overview.</Text>
        <Selector label="Remind me about bills ahead of time" description="Subscriptions use their own reminder days." value={String(leadDays)} options={leadOptions}
          onChange={(value) => setLeadDays(Number(value) as ReminderLeadDays)} />
        <Switch label="Evening nudge to log spending" description="After 7 pm, when nothing is logged today." labelPosition="start" labelSpacing="spread"
          value={eveningNudge} onChange={setEveningNudge} className="settings-toggle-row" />
      </Stack>
      <Stack className="settings-group" gap={3}>
        <Heading level={3}>Notifications</Heading>
        <Switch label="Browser notifications" description={helper} labelPosition="start" labelSpacing="spread" className="settings-toggle-row"
          value={enabled && granted} isDisabled={permission === 'unsupported' || permission === 'denied'}
          onChange={(next) => void toggleNotifications(next)} />
        {enabled && granted && (
          <Button label="Send a test notification" variant="ghost" size="sm" type="button"
            onClick={() => void showReminderNotification({ id: 'test', kind: 'log-spending', level: 'info', title: 'Kinsen reminders are on', detail: 'You will see bills and renewals here when you open Kinsen.', dueDate: null, amount: null, href: '/' })} />
        )}
      </Stack>
    </Stack>
  )
}
