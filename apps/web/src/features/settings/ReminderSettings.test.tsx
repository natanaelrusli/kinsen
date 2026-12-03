import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultPreferences, useSettingsStore } from '../../shared/state/settings-store'
import { ReminderSettings } from './ReminderSettings'

function mockNotification(permission: NotificationPermission, requested: NotificationPermission = permission) {
  const requestPermission = vi.fn().mockResolvedValue(requested)
  vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission, requestPermission }))
  return requestPermission
}

beforeEach(() => { window.localStorage.clear(); useSettingsStore.setState({ ...defaultPreferences }) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('ReminderSettings', () => {
  it('turns notifications on only when permission is granted', async () => {
    const request = mockNotification('default', 'granted')
    render(<ReminderSettings />)
    fireEvent.click(screen.getByRole('switch', { name: 'Browser notifications' }))
    expect(request).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(useSettingsStore.getState().notificationsEnabled).toBe(true))
    expect(screen.getByRole('button', { name: 'Send a test notification' })).toBeInTheDocument()
  })

  it('keeps the switch off when the prompt is dismissed or denied', async () => {
    mockNotification('default', 'denied')
    render(<ReminderSettings />)
    fireEvent.click(screen.getByRole('switch', { name: 'Browser notifications' }))
    await waitFor(() => expect(screen.getByText('Blocked in your browser settings')).toBeInTheDocument())
    expect(useSettingsStore.getState().notificationsEnabled).toBe(false)
  })

  it('shows blocked help and never requests when already denied', () => {
    const request = mockNotification('denied')
    render(<ReminderSettings />)
    expect(screen.getByText('Blocked in your browser settings')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: 'Browser notifications' }))
    expect(request).not.toHaveBeenCalled()
    expect(useSettingsStore.getState().notificationsEnabled).toBe(false)
  })

  it('explains when the browser has no notification support', () => {
    vi.stubGlobal('Notification', undefined)
    render(<ReminderSettings />)
    expect(screen.getByText('This browser doesn’t support notifications')).toBeInTheDocument()
  })

  it('saves the evening nudge', () => {
    mockNotification('default')
    render(<ReminderSettings />)
    fireEvent.click(screen.getByRole('switch', { name: 'Evening nudge to log spending' }))
    expect(useSettingsStore.getState().eveningNudge).toBe(true)
  })
})
