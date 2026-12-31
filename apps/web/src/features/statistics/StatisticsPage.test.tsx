import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSampleSnapshot } from '@kinsen/budget-domain'
import { addMonths } from '@kinsen/budget-domain/date-only'
import { localToday } from '../../shared/format/date'
import { useBudgetStore } from '../../shared/state/budget-store'
import { StatisticsPage } from './StatisticsPage'

class StubObserver { observe() {} unobserve() {} disconnect() {} }

beforeEach(() => vi.stubGlobal('ResizeObserver', StubObserver))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useBudgetStore.setState(useBudgetStore.getInitialState(), true)
})

function renderPage(dates: ReturnType<typeof localToday>[]) {
  const transactions = dates.map((date, index) => ({ id: `t${index}`, description: 'Lunch', categoryId: 'food', amount: 50_000, date }))
  useBudgetStore.setState({ status: 'ready', snapshot: { ...createSampleSnapshot(localToday()), transactions } })
  render(<MemoryRouter><main><StatisticsPage /></main></MemoryRouter>)
}

describe('StatisticsPage', () => {
  it('shows every section and compares with past months', () => {
    renderPage([addMonths(`${localToday().slice(0, 7)}-01` as ReturnType<typeof localToday>, -1), localToday()])
    for (const name of ['Spending by month', 'Categories this month', 'Average by day of the week', 'Most frequent expenses']) expect(screen.getByRole('heading', { name })).toBeInTheDocument()
    expect(screen.getByText('Across 1 full month')).toBeInTheDocument()
    expect(screen.getByText(/2 times/)).toBeInTheDocument()
  })

  it('makes no comparison with only one month of data', () => {
    renderPage([localToday()])
    expect(screen.getByText('Comparisons need one full past month')).toBeInTheDocument()
    expect(screen.queryByText(/than usual/)).not.toBeInTheDocument()
  })

  it('shows an empty state without spending', () => {
    renderPage([])
    expect(screen.getByText('No spending in these months')).toBeInTheDocument()
  })
})
