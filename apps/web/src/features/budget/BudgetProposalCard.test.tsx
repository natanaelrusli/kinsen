import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { BudgetProposal, Category } from '@kinsen/budget-domain'
import { BudgetProposalCard } from './BudgetProposalCard'

const categories: Category[] = [{ id: 'food', name: 'Eating out', mode: 'DAILY', bucket: 'FLEXIBLE', allocation: 1_000_000, color: '#112233' }]
const proposal: BudgetProposal = {
  basis: { startDate: '2026-11-01', endDate: '2026-11-30' }, target: { startDate: '2026-12-01', endDate: '2026-12-31' }, rollsForward: true,
  items: [{ categoryId: 'food', current: 1_000_000, suggested: 1_160_000, delta: 160_000, reason: 'OVERSPENT', evidence: { spent: 1_100_000, allocation: 1_000_000, windows: 1 }, outlierAdjusted: false, capped: false, scaled: false }],
  totalCurrent: 1_000_000, totalSuggested: 1_160_000, unallocated: 0, overTotal: 0, windowsUsed: 1,
}

describe('BudgetProposalCard', () => {
  it('shows the category by name with its evidence and fires apply / dismiss', () => {
    const onApply = vi.fn(), onDismiss = vi.fn()
    render(<BudgetProposalCard proposal={proposal} categories={categories} onApply={onApply} onDismiss={onDismiss} />)
    expect(screen.getByText('Eating out')).toBeTruthy()
    expect(screen.getByText('Needs more')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Use these amounts' }))
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(onApply).toHaveBeenCalledOnce(); expect(onDismiss).toHaveBeenCalledOnce()
  })

  it('renders nothing when no category would change', () => {
    const { container } = render(<BudgetProposalCard proposal={{ ...proposal, items: [{ ...proposal.items[0]!, delta: 0, reason: 'UNCHANGED' }] }} categories={categories} onApply={vi.fn()} onDismiss={vi.fn()} />)
    expect(container.textContent).toBe('')
  })
})
