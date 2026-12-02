import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addDays, createSampleSnapshot, type BudgetSnapshot, type DateOnly } from '@kinsen/budget-domain'
import { useSettingsStore } from '../../shared/state/settings-store'
import { WeeklyPaceCard } from './WeeklyPaceCard'

const today = '2026-12-10' as DateOnly
function snapshot(): BudgetSnapshot {
  const sample = createSampleSnapshot(today)
  return { ...sample, period: { ...sample.period!, startDate: '2026-12-01' as DateOnly, endDate: '2026-12-31' as DateOnly, isSample: false }, transactions: [], plannedExpenses: [], subscriptions: [] }
}
beforeEach(() => useSettingsStore.setState({ weeklyPace: true, essentialCategoryIds: null, noSpendDays: [] }))
afterEach(cleanup)

describe('WeeklyPaceCard', () => {
  it('invites logging instead of scolding when nothing is logged', () => {
    render(<WeeklyPaceCard snapshot={snapshot()} today={today} />)
    expect(screen.getByText('Log your spending to see your week')).toBeInTheDocument()
    expect(screen.getByText('Start your streak today')).toBeInTheDocument()
    expect(screen.queryByText(/lost|broke/i)).not.toBeInTheDocument()
  })

  it('counts a day marked "nothing spent" and then hides the button', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<WeeklyPaceCard snapshot={snapshot()} today={today} />)
    await user.click(screen.getByRole('button', { name: 'Nothing spent today' }))
    expect(screen.queryByRole('button', { name: 'Nothing spent today' })).not.toBeInTheDocument()
    expect(useSettingsStore.getState().noSpendDays).toEqual([today])
    // The next day, yesterday is complete and counts as within the number.
    rerender(<WeeklyPaceCard snapshot={snapshot()} today={addDays(today, 1)} />)
    expect(screen.getByText(/1 of 1 day within your daily number/)).toBeInTheDocument()
    expect(screen.getByText('1-day streak')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Spending health 100 out of 100, Strong/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nothing spent today' })).toBeInTheDocument()
  })

  it('renders nothing for the sample budget or when switched off', () => {
    const { container, rerender } = render(<WeeklyPaceCard snapshot={createSampleSnapshot(today)} today={today} />)
    expect(container).toBeEmptyDOMElement()
    useSettingsStore.setState({ weeklyPace: false })
    rerender(<WeeklyPaceCard snapshot={snapshot()} today={today} />)
    expect(container).toBeEmptyDOMElement()
  })
})
