import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AttentionItem } from '@kinsen/budget-domain'
import { useBudgetStore } from '../../shared/state/budget-store'
import { defaultPreferences, useSettingsStore } from '../../shared/state/settings-store'

const show = vi.hoisted(() => vi.fn().mockResolvedValue(true))
const items = vi.hoisted(() => ({ current: [] as AttentionItem[] }))
vi.mock('./useAttentionItems', () => ({ useAttentionItems: () => items.current }))
vi.mock('./reminder-notifications', async (original) => ({ ...(await original<typeof import('./reminder-notifications')>()), showReminderNotification: show }))
import { ReminderNotifier } from './ReminderNotifier'

const make = (id: string): AttentionItem => ({ id, kind: 'commitment', level: 'soon', title: id, detail: id, dueDate: null, amount: null, href: '/' })

beforeEach(() => {
  window.localStorage.clear()
  show.mockReset()
  show.mockResolvedValue(true)
  items.current = ['a', 'b', 'c', 'd', 'e'].map(make)
  vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'granted' }))
  useSettingsStore.setState({ ...defaultPreferences, notificationsEnabled: true })
  useBudgetStore.setState({ overview: { today: '2026-12-10' } as never })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useBudgetStore.setState(useBudgetStore.getInitialState(), true)
})

describe('ReminderNotifier', () => {
  it('shows at most 3 notifications per run and not again for the same ids the same day', async () => {
    const { rerender } = render(<ReminderNotifier />)
    await waitFor(() => expect(show).toHaveBeenCalledTimes(3))
    expect(show.mock.calls.map(([item]) => item.id)).toEqual(['a', 'b', 'c'])
    items.current = [...items.current]
    rerender(<ReminderNotifier />)
    // The remaining two are still new; the first three are not repeated.
    await waitFor(() => expect(show).toHaveBeenCalledTimes(5))
    expect(show.mock.calls.slice(3).map(([item]) => item.id)).toEqual(['d', 'e'])
    items.current = [...items.current]
    rerender(<ReminderNotifier />)
    expect(show).toHaveBeenCalledTimes(5)
  })

  it('stays quiet when disabled or permission is not granted', () => {
    useSettingsStore.setState({ notificationsEnabled: false })
    render(<ReminderNotifier />)
    expect(show).not.toHaveBeenCalled()
    cleanup()
    useSettingsStore.setState({ notificationsEnabled: true })
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'denied' }))
    render(<ReminderNotifier />)
    expect(show).not.toHaveBeenCalled()
  })

  it('resets the stored opt-in when permission was revoked', () => {
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'denied' }))
    render(<ReminderNotifier />)
    expect(useSettingsStore.getState().notificationsEnabled).toBe(false)
  })

  it('does not mark reminders that could not be shown, so they retry', async () => {
    items.current = [make('a')]
    show.mockResolvedValue(false)
    const { rerender } = render(<ReminderNotifier />)
    await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
    items.current = [make('a')]
    rerender(<ReminderNotifier />)
    await waitFor(() => expect(show).toHaveBeenCalledTimes(2))
  })
})
