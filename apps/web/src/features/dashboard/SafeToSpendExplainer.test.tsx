import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { calculateOverview, createSampleSnapshot, type DateOnly, type SafeToSpendResult } from '@kinsen/budget-domain'
import { SafeToSpendExplainer } from './SafeToSpendExplainer'

afterEach(cleanup)
const today = '2026-12-01' as DateOnly

describe('SafeToSpendExplainer', () => {
  it('walks through the calculation with the real numbers', () => {
    const overview = calculateOverview(createSampleSnapshot(today), today)
    render(<SafeToSpendExplainer overview={overview} />)
    fireEvent.click(screen.getByRole('button', { name: 'How is this calculated?' }))
    expect(screen.getByText('Total budget')).toBeInTheDocument()
    expect(screen.getByText('Unpaid commitments')).toBeInTheDocument()
    expect(screen.getByText(String(overview.remainingDays))).toBeInTheDocument()
    expect(screen.getByText(/tomorrow’s number is higher/)).toBeInTheDocument()
  })

  it('shows the cash cap and the lower result when cash limits the plan', () => {
    const overview = calculateOverview(createSampleSnapshot(today), today)
    const safe: SafeToSpendResult = { amount: 1000, plan: overview.safeToSpendToday, cashCap: 1000, limitedByCash: true, dailyUseCash: 5000, cashAsOf: today, cashStale: false, cardBills: 0 }
    render(<SafeToSpendExplainer overview={overview} safe={safe} />)
    fireEvent.click(screen.getByRole('button', { name: 'How is this calculated?' }))
    expect(screen.getByText('Your plan allows')).toBeInTheDocument()
    expect(screen.getByText('Daily-use cash cap')).toBeInTheDocument()
    expect(screen.getByText('The lower of the two')).toBeInTheDocument()
  })

  it('renders nothing without a budget period', () => {
    const overview = calculateOverview(createSampleSnapshot(today), today)
    const { container } = render(<SafeToSpendExplainer overview={{ ...overview, snapshot: { ...overview.snapshot, period: null } }} />)
    expect(container).toBeEmptyDOMElement()
  })
})
