import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSampleSnapshot, type DateOnly } from '@kinsen/budget-domain'
import { useBudgetStore } from '../../shared/state/budget-store'
import { BudgetPage } from './BudgetPage'

const snapshot = createSampleSnapshot('2026-10-08' as DateOnly)

beforeEach(() => {
  useBudgetStore.setState({ status: 'ready', snapshot, overview: null })
})

afterEach(() => {
  cleanup()
  useBudgetStore.setState(useBudgetStore.getInitialState(), true)
})

describe('BudgetPage landmarks', () => {
  it('keeps its heading and content inside the shell main landmark', () => {
    render(
      <MemoryRouter>
        <main><BudgetPage /></main>
      </MemoryRouter>,
    )

    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(screen.getByRole('heading', { name: 'Budget settings', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'How much, and for when?', level: 2 })).toBeInTheDocument()
  })
})

describe('BudgetPage simplified setup', () => {
  it('shows everything on one page and reports how much is left to assign', async () => {
    render(<MemoryRouter><main><BudgetPage /></main></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Give each category an amount', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('Every rupiah has a place')).toBeInTheDocument()
  })

  it('offers a one-tap fix when categories do not add up to the total', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><main><BudgetPage /></main></MemoryRouter>)
    const total = screen.getByLabelText('Total budget')
    await user.clear(total)
    await user.type(total, '13000000')
    expect(screen.getByText(/1\.000\.000.* left to assign/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Add .* to Food & groceries$/ }))
    expect(screen.getByText('Every rupiah has a place')).toBeInTheDocument()
  })
})
