import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { calculateOverview, createSampleSnapshot } from '@kinsen/budget-domain'
import { useBudgetStore } from '../../shared/state/budget-store'
import { useElectricityStore } from '../../shared/state/electricity-store'
import { defaultPreferences, useSettingsStore } from '../../shared/state/settings-store'
import { useAttentionItems } from './useAttentionItems'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 10, 18, 59, 0))
  const snapshot = createSampleSnapshot('2026-12-10')
  snapshot.transactions = []
  useBudgetStore.setState({ overview: calculateOverview(snapshot, '2026-12-10') })
  useElectricityStore.setState({ status: 'ready', observations: [] })
  useSettingsStore.setState({ ...defaultPreferences, eveningNudge: true })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  useBudgetStore.setState(useBudgetStore.getInitialState(), true)
})

describe('useAttentionItems evening nudge', () => {
  it('appears when the app stays open across 19:00', () => {
    const { result } = renderHook(() => useAttentionItems())
    expect(result.current.some((item) => item.kind === 'log-spending')).toBe(false)
    act(() => { vi.advanceTimersByTime(61_000) })
    expect(result.current.some((item) => item.kind === 'log-spending')).toBe(true)
  })

  it('sets no timer when the nudge is off', () => {
    useSettingsStore.setState({ eveningNudge: false })
    const { result } = renderHook(() => useAttentionItems())
    act(() => { vi.advanceTimersByTime(120_000) })
    expect(result.current.some((item) => item.kind === 'log-spending')).toBe(false)
  })
})
