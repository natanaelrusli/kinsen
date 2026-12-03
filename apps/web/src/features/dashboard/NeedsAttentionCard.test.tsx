import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { calculateOverview, createSampleSnapshot, type BudgetSnapshot, type PlannedExpense } from '@kinsen/budget-domain'
import { useBudgetStore } from '../../shared/state/budget-store'
import { useElectricityStore } from '../../shared/state/electricity-store'
import { defaultPreferences, useSettingsStore } from '../../shared/state/settings-store'
import { NeedsAttentionCard } from './NeedsAttentionCard'

const today = '2026-12-10'
const planned = (id: string, dueDate: string): PlannedExpense => ({ id, name: `Bill ${id}`, categoryId: 'housing', amount: 100_000, dueDate, cadence: null })

function load(plannedExpenses: PlannedExpense[]) {
  const sample = createSampleSnapshot(today)
  const snapshot: BudgetSnapshot = { ...sample, period: { ...sample.period!, startDate: '2026-12-01', endDate: '2026-12-31', isSample: false }, transactions: [], plannedExpenses, subscriptions: [] }
  const category = snapshot.categories.find((c) => c.mode === 'SCHEDULED')!.id
  snapshot.plannedExpenses = plannedExpenses.map((item) => ({ ...item, categoryId: category }))
  useBudgetStore.setState({ overview: calculateOverview(snapshot, today) })
}

beforeEach(() => {
  useSettingsStore.setState({ ...defaultPreferences })
  useElectricityStore.setState({ status: 'ready', observations: [] })
})
afterEach(() => {
  cleanup()
  useBudgetStore.setState(useBudgetStore.getInitialState(), true)
})

describe('NeedsAttentionCard', () => {
  it('lists reminders as links, most urgent first, and summarises the overflow', () => {
    load(['1', '2', '3', '4', '5', '6', '7'].map((id, index) => planned(id, index === 0 ? '2026-12-05' : '2026-12-11')))
    render(<MemoryRouter><NeedsAttentionCard /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: '7 things to look at' })).toBeInTheDocument()
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(5)
    expect(links[0]).toHaveTextContent('Bill 1 is overdue')
    expect(links[0]).toHaveAttribute('href', '/commitments')
    expect(screen.getByText('+2 more')).toBeInTheDocument()
  })

  it('renders nothing when there is nothing to do', () => {
    load([planned('1', '2026-12-30')])
    const { container } = render(<MemoryRouter><NeedsAttentionCard /></MemoryRouter>)
    expect(container).toBeEmptyDOMElement()
  })
})
