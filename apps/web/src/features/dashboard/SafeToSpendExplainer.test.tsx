import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { calculateOverview, createSampleSnapshot, type DateOnly } from '@kinsen/budget-domain'
import { SafeToSpendExplainer } from './SafeToSpendExplainer'

afterEach(cleanup)
const today = '2026-12-01' as DateOnly

describe('SafeToSpendExplainer', () => {
  it('walks through the calculation with the real numbers', () => {
    const overview = calculateOverview(createSampleSnapshot(today), today)
    render(<SafeToSpendExplainer overview={overview} />)
    expect(screen.getByText('How is this calculated?')).toBeInTheDocument()
    expect(screen.getByText('Total budget')).toBeInTheDocument()
    expect(screen.getByText('Unpaid commitments')).toBeInTheDocument()
    expect(screen.getByText(String(overview.remainingDays))).toBeInTheDocument()
    expect(screen.getByText(/tomorrow’s number is higher/)).toBeInTheDocument()
  })

  it('renders nothing without a budget period', () => {
    const overview = calculateOverview(createSampleSnapshot(today), today)
    const { container } = render(<SafeToSpendExplainer overview={{ ...overview, snapshot: { ...overview.snapshot, period: null } }} />)
    expect(container).toBeEmptyDOMElement()
  })
})
