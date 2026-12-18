import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CreditCardFace } from './CreditCardFace'

afterEach(cleanup)

describe('CreditCardFace', () => {
  it('shows the issuer, name, balance and bill dates', () => {
    render(<CreditCardFace name="Everyday Visa" institution="BCA" balance={1_250_000} billing={{ statementDate: '2026-12-25', dueDate: '2027-01-10' }} />)
    expect(screen.getByRole('group', { name: /Everyday Visa credit card, .*1\.250\.000 owed/ })).toBeInTheDocument()
    expect(screen.getByText('BCA')).toBeInTheDocument()
    expect(screen.getByText('Statement')).toBeInTheDocument()
    expect(screen.getByText('Due')).toBeInTheDocument()
  })
  it('omits the dates for a card without a bill date', () => {
    render(<CreditCardFace name="Old card" institution="BNI" balance={0} billing={null} />)
    expect(screen.queryByText('Statement')).not.toBeInTheDocument()
  })
})
