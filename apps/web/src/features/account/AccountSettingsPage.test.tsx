import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBudgetStore } from '../../shared/state/budget-store'
import { AccountSettingsPage } from './AccountSettingsPage'

vi.mock('@clerk/react', () => ({
  useAuth: () => ({ signOut: vi.fn() }),
}))

describe('AccountSettingsPage', () => {
  beforeEach(() => useBudgetStore.setState({ syncStatus: 'ACCOUNT_MISMATCH' }))
  afterEach(() => {
    cleanup()
    useBudgetStore.setState({ syncStatus: 'LOCAL' })
  })

  it('blocks reset when the API budget belongs to another Clerk account', () => {
    render(<MemoryRouter><AccountSettingsPage /></MemoryRouter>)

    const resetButton = screen.getByRole('button', { name: 'Reset all data' })
    expect(screen.getByRole('alert')).toHaveTextContent('linked to a different Clerk account')
    expect(resetButton).toBeDisabled()

    fireEvent.click(resetButton)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('allows reset after sync confirms API ownership', () => {
    useBudgetStore.setState({ syncStatus: 'SYNCED' })
    render(<MemoryRouter><AccountSettingsPage /></MemoryRouter>)

    const resetButton = screen.getByRole('button', { name: 'Reset all data' })
    expect(resetButton).toBeEnabled()
    expect(screen.getByText(/Budget, asset and PLN Token Tracker data is cleared from the Kinsen API/)).toBeInTheDocument()

    fireEvent.click(resetButton)
    expect(screen.getByRole('dialog', { name: 'Reset all account data?' })).toBeInTheDocument()
    expect(screen.getByText(/assets, liabilities, and PLN Token Tracker readings on the server and this device/)).toBeInTheDocument()
  })

  it('shows the release version with the commit SHA of the build', () => {
    vi.stubGlobal('__APP_VERSION__', 'v1.16.0')
    vi.stubGlobal('__APP_COMMIT__', 'a374194')
    vi.stubGlobal('__APP_COMMITS_AHEAD__', 3)
    vi.stubGlobal('__APP_DIRTY__', false)
    render(<MemoryRouter><AccountSettingsPage /></MemoryRouter>)

    expect(screen.getByRole('heading', { name: 'Kinsen v1.16.0' })).toBeInTheDocument()
    expect(screen.getByTestId('build-commit')).toHaveTextContent('a374194')
    expect(screen.getByText(/3 commits after v1\.16\.0/)).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})
