import userEvent from '@testing-library/user-event'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
const toasts: Array<{ body?: unknown; type?: string }> = []
vi.mock('@astryxdesign/core/Toast', () => ({ useToast: () => (options: { body?: unknown; type?: string }) => { toasts.push(options) } }))
import { calculateOverview, createSampleSnapshot } from '@kinsen/budget-domain'
import type { DateOnly } from '@kinsen/budget-domain'
import type { BudgetUseCases } from '../../application/use-cases/budget-use-cases'
import { useAssetStore } from '../../shared/state/asset-store'
import { useBudgetStore } from '../../shared/state/budget-store'
import { afterEach, expect, it, vi } from 'vitest'
import { TransactionForm } from './TransactionForm'

const today = '2026-11-19' as DateOnly
const calls: unknown[] = []
const originalMatchMedia = window.matchMedia
afterEach(() => { cleanup(); window.matchMedia = originalMatchMedia })

function setPhone(phone: boolean) {
  window.matchMedia = ((media: string) => ({ matches: phone && media.includes('max-width: 1023.98px'), media, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia
}

it.each([false, true])('saves a new expense (phone=%s)', async (phone) => {
  setPhone(phone)
  calls.length = 0
  const snapshot = createSampleSnapshot(today)
  useBudgetStore.setState({ status: 'ready', snapshot, overview: calculateOverview(snapshot, today), runMutation: vi.fn(async (op: (u: BudgetUseCases) => Promise<void>) => op({ saveTransaction: async (t: unknown) => { calls.push(t) } } as unknown as BudgetUseCases)) })
  useAssetStore.setState({ status: 'ready', data: { assets: [], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] } })
  const user = userEvent.setup()
  render(<TransactionForm open onClose={vi.fn()} />)
  await user.type(screen.getByRole('textbox', { name: /Amount/ }), '25000')
  await user.type(screen.getByRole('combobox', { name: /Description/ }), 'Lunch')
  await user.click(screen.getByRole('button', { name: 'Save expense' }))
  await waitFor(() => expect(calls).toHaveLength(1))
})

it('toasts the problem on a phone when Save is pressed with invalid fields', async () => {
  setPhone(true)
  toasts.length = 0
  const snapshot = createSampleSnapshot(today)
  useBudgetStore.setState({ status: 'ready', snapshot, overview: calculateOverview(snapshot, today), runMutation: vi.fn() })
  useAssetStore.setState({ status: 'ready', data: { assets: [], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] } })
  const user = userEvent.setup()
  render(<TransactionForm open onClose={vi.fn()} />)
  await user.click(screen.getByRole('button', { name: 'Save expense' }))
  await waitFor(() => expect(toasts.some((toast) => toast.type === 'error')).toBe(true))
  expect(String(toasts.at(-1)?.body)).toMatch(/Description|Amount/)
})
