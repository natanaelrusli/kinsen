import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSampleSnapshot, type DateOnly } from '@kinsen/budget-domain'
import { useBudgetStore } from '../../shared/state/budget-store'
import { BudgetPage } from './BudgetPage'

const snapshot = createSampleSnapshot('2026-10-08' as DateOnly)

beforeEach(() => {
  window.localStorage.clear()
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
  it('shows everything on one page and says where the unassigned money will go', async () => {
    render(<MemoryRouter><main><BudgetPage /></main></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Give each category an amount', level: 2 })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: /Send leftover to Cold money/ })).toBeChecked()
    expect(screen.queryByLabelText('Cold money')).not.toBeInTheDocument()
  })

  it('lets leftover stay as Cold money instead of demanding a full assignment', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><main><BudgetPage /></main></MemoryRouter>)
    const total = screen.getByLabelText('Total budget')
    await user.clear(total)
    await user.type(total, '13000000')
    expect(screen.getByText(/will stay as Cold money/)).toBeInTheDocument()
    expect(screen.queryByText(/left to assign/)).not.toBeInTheDocument()
  })

  it('saves leftover into the reserve and logs why it changed', async () => {
    const user = userEvent.setup()
    const saveBudget = vi.fn().mockResolvedValue(undefined)
    useBudgetStore.setState({ runMutation: ((fn: (cases: unknown) => Promise<void>) => fn({ saveBudget })) as never, snapshot: { ...snapshot, period: { ...snapshot.period!, isSample: false, reserveAmount: 2_000_000, flexibleAllocation: snapshot.period!.flexibleAllocation, plannedAllocation: snapshot.period!.plannedAllocation } } })
    render(<MemoryRouter><main><BudgetPage /></main></MemoryRouter>)
    const total = screen.getByLabelText('Total budget')
    const original = snapshot.period!.totalAmount
    await user.clear(total)
    await user.type(total, String(original + 500_000))
    await user.click(screen.getByRole('button', { name: 'Save budget' }))
    expect(saveBudget).toHaveBeenCalledTimes(1)
    const [period] = saveBudget.mock.calls[0] as [{ reserveAmount: number; reserveLog: Array<{ change: number; reserveAfter: number; reason: string }> }]
    const assigned = snapshot.categories.reduce((sum, category) => sum + category.allocation, 0)
    expect(period.reserveAmount).toBe(original + 500_000 - assigned)
    expect(period.reserveLog.at(-1)).toMatchObject({ change: period.reserveAmount - 2_000_000, reserveAfter: period.reserveAmount, reason: 'AUTO_LEFTOVER' })
  })

  it('goes back to requiring a full assignment when the switch is off, with a one-tap fix', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><main><BudgetPage /></main></MemoryRouter>)
    await user.click(screen.getByRole('switch', { name: /Send leftover to Cold money/ }))
    expect(screen.getByLabelText('Cold money')).toBeInTheDocument()
    const total = screen.getByLabelText('Total budget')
    await user.clear(total)
    await user.type(total, '13000000')
    expect(screen.getByText(/1\.000\.000.* left to assign/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Add .* to Food & groceries$/ }))
    expect(screen.getByText('Every rupiah has a place')).toBeInTheDocument()
  })

  it('shows the Cold money log newest first', () => {
    const period = { ...snapshot.period!, isSample: false, reserveLog: [
      { id: 'a', date: '2026-10-01' as DateOnly, change: 1_000_000, reserveAfter: 3_000_000, reason: 'AUTO_LEFTOVER' as const },
      { id: 'b', date: '2026-10-05' as DateOnly, change: -250_000, reserveAfter: 2_750_000, reason: 'AUTO_LEFTOVER' as const },
    ] }
    useBudgetStore.setState({ snapshot: { ...snapshot, period } })
    render(<MemoryRouter><main><BudgetPage /></main></MemoryRouter>)
    const items = screen.getAllByRole('listitem').filter((item) => item.className.includes('cold-money-log-item'))
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Assigned more, so Cold money gave it back')
    expect(items[1]).toHaveTextContent('Leftover moved to Cold money')
  })
})
