import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { calculateOverview, createSampleSnapshot } from '@kinsen/budget-domain'
import { useBudgetStore } from '../../shared/state/budget-store'
import { OverBudgetRecovery } from './OverBudgetRecovery'

afterEach(() => {
  cleanup()
  useBudgetStore.setState(useBudgetStore.getInitialState(), true)
})

function overview() {
  const snapshot = createSampleSnapshot('2026-10-08')
  snapshot.transactions.push(
    { id: 'a', description: 'Dinner', categoryId: 'food', amount: 3_000_000, date: '2026-10-08' },
    { id: 'b', description: 'Flight fee', categoryId: 'transport', amount: 1_600_000, date: '2026-10-08' },
  )
  return calculateOverview(snapshot, '2026-10-08')
}

describe('OverBudgetRecovery', () => {
  it('lets the user fix one category at a time', async () => {
    const runMutation = vi.fn().mockResolvedValue(undefined)
    useBudgetStore.setState({ runMutation })
    const saveBudget = vi.fn()
    render(<MemoryRouter><OverBudgetRecovery overview={overview()} /></MemoryRouter>)
    await userEvent.click(screen.getByRole('button', { name: 'Fix Transport' }))
    expect(runMutation).toHaveBeenCalledTimes(1)
    await runMutation.mock.calls[0]![0]({ saveBudget })
    const [period, categories] = saveBudget.mock.calls[0]!
    // Only Transport was topped up; Food keeps its original allocation.
    expect(categories.find((c: { id: string }) => c.id === 'transport').allocation).toBe(1_750_000)
    expect(categories.find((c: { id: string }) => c.id === 'food').allocation).toBe(3_000_000)
    expect(period.totalAmount).toBe(12_000_000)
  })
})
