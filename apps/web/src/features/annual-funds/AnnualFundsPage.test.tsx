import { LinkProvider } from '@astryxdesign/core/Link'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Link as RouterLink, MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSampleSnapshot, type BudgetSnapshot, type PlannedExpense } from '@kinsen/budget-domain'
import { useBudgetStore } from '../../shared/state/budget-store'
import { AnnualFundsPage } from './AnnualFundsPage'

const yearly = (id: string, name: string, dueDate: string, amount: number): PlannedExpense => ({ id, name, categoryId: 'housing', amount, dueDate, cadence: 'YEARLY' })

function load(plannedExpenses: PlannedExpense[]) {
  const sample = createSampleSnapshot('2026-12-03')
  const snapshot: BudgetSnapshot = { ...sample, transactions: [], plannedExpenses, subscriptions: [] }
  useBudgetStore.setState({ snapshot, status: 'ready' })
}
function renderPage() {
  return render(<MemoryRouter><LinkProvider component={RouterLink}><AnnualFundsPage /></LinkProvider></MemoryRouter>)
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 3, 12)) })
afterEach(() => { cleanup(); vi.useRealTimers(); useBudgetStore.setState(useBudgetStore.getInitialState(), true) })

describe('AnnualFundsPage', () => {
  it('lists yearly bills with totals and urgency', () => {
    load([yearly('ins', 'Car insurance', '2025-01-20', 2_400_000), yearly('tax', 'Vehicle tax', '2025-09-01', 1_200_000)])
    renderPage()
    // The first fund is also named in the "Next due" card.
    expect(screen.getAllByText('Car insurance')).toHaveLength(2)
    expect(screen.getByText('Vehicle tax')).toBeInTheDocument()
    expect(screen.getByText('Next due')).toBeInTheDocument()
    expect(screen.getAllByRole('progressbar')).toHaveLength(2)
    expect(screen.getByLabelText('Due soon')).toBeInTheDocument()
    expect(screen.getByLabelText('On track')).toBeInTheDocument()
    expect(screen.getByText('Set this aside each month so nothing surprises you')).toBeInTheDocument()
    expect(screen.getByText('2 yearly bills')).toBeInTheDocument()
  })

  it('flags a recently missed bill as overdue', () => {
    load([yearly('ins', 'Car insurance', '2025-11-20', 2_400_000)])
    renderPage()
    expect(screen.getByLabelText('Overdue')).toBeInTheDocument()
    expect(screen.getByText('Car insurance · Overdue')).toBeInTheDocument()
  })

  it('shows an empty state linking to commitments', () => {
    load([])
    renderPage()
    expect(screen.getByRole('link', { name: 'Add a yearly commitment' })).toHaveAttribute('href', '/commitments')
  })

  it('opens the calculation explainer', () => {
    load([yearly('ins', 'Car insurance', '2025-01-20', 2_400_000)])
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'How is this calculated?' }))
    expect(screen.getByText(/divided by 30.44/)).toBeInTheDocument()
  })
})
