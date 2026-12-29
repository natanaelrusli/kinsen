import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ userId: 'user_a' }))
vi.mock('@clerk/react', () => ({
  useAuth: () => ({ isLoaded: true, userId: auth.userId }),
  ClerkLoaded: ({ children }: { children: React.ReactNode }) => children,
  ClerkLoading: () => null,
  Show: ({ when, children }: { when: string; children: React.ReactNode }) => when === 'signed-in' ? children : null,
  SignInButton: () => null, SignUpButton: () => null, UserButton: () => null,
}))
const shownTo = vi.hoisted(() => [] as string[])
const restartApp = vi.hoisted(() => vi.fn())
vi.mock('./shared/restart-app', () => ({ restartApp }))
vi.mock('./shared/components/UpdatePrompt', () => ({ UpdatePrompt: () => null }))
vi.mock('./shared/components/AppShell', () => ({ AppShell: () => { shownTo.push(auth.userId); return <p>Budget opened</p> } }))
vi.mock('./shared/sync/document-sync', async (original) => ({ ...await original<object>(), startDocumentSync: () => () => undefined }))

describe('signing in on a shared browser', () => {
  beforeEach(() => { window.localStorage.clear(); window.localStorage.setItem('kinsen-budget-clerk-owner', 'user_a'); vi.resetModules() })
  afterEach(() => { cleanup(); restartApp.mockClear(); shownTo.length = 0; window.localStorage.clear() })

  it('opens the budget for the account whose data is on this page', async () => {
    auth.userId = 'user_a'
    const { App } = await import('./App')
    render(<App />)
    expect(await screen.findByText('Budget opened')).toBeInTheDocument()
    expect(restartApp).not.toHaveBeenCalled()
  })

  it("never shows one account's data to another: it switches accounts and reloads instead", async () => {
    auth.userId = 'user_b'
    const { App } = await import('./App')
    render(<App />)
    expect(screen.getByText('Loading your budget…')).toBeInTheDocument()
    expect(screen.queryByText('Budget opened')).not.toBeInTheDocument()
    expect(window.localStorage.getItem('kinsen-active-account')).toBe('user_b')
    expect(restartApp).toHaveBeenCalled()
  })

  it('hides the open budget in the same render in which Clerk switches to another account', async () => {
    auth.userId = 'user_a'
    const { App } = await import('./App')
    const { rerender } = render(<App />)
    expect(await screen.findByText('Budget opened')).toBeInTheDocument()
    auth.userId = 'user_b'
    rerender(<App />)
    expect(screen.queryByText('Budget opened')).not.toBeInTheDocument()
    expect(shownTo).not.toContain('user_b')
    expect(restartApp).toHaveBeenCalled()
  })
})
