import userEvent from '@testing-library/user-event'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { calculateOverview, createSampleSnapshot } from '@kinsen/budget-domain'
import type { DateOnly } from '@kinsen/budget-domain'
import type { BudgetUseCases } from '../../application/use-cases/budget-use-cases'
import { useAssetStore } from '../../shared/state/asset-store'
import { useBudgetStore } from '../../shared/state/budget-store'
import { useSettingsStore } from '../../shared/state/settings-store'
import { afterEach, expect, it, vi } from 'vitest'
import { TransactionForm } from './TransactionForm'

const today = '2026-11-19' as DateOnly
afterEach(() => { cleanup(); useSettingsStore.setState({ defaultPaidFromAssetId: null }) })

const cash = { id: 'cash', name: 'Cash', type: 'CASH', institution: 'Wallet', nativeCurrency: 'IDR', balanceMode: 'LEDGER', createdAt: today } as never

function setup(useCases: Partial<BudgetUseCases>) {
  const snapshot = createSampleSnapshot(today)
  useBudgetStore.setState({ status: 'ready', snapshot, overview: calculateOverview(snapshot, today), runMutation: vi.fn(async (op: (u: BudgetUseCases) => Promise<void>) => op(useCases as BudgetUseCases)) })
  useAssetStore.setState({ status: 'ready', data: { assets: [cash], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] } })
}

it('pre-selects the default account on a new expense', async () => {
  useSettingsStore.setState({ defaultPaidFromAssetId: 'cash' })
  const saved: unknown[] = []
  setup({ saveTransaction: async (_t, paidFrom) => { saved.push(paidFrom) } })
  const user = userEvent.setup()
  render(<TransactionForm open onClose={vi.fn()} />)
  await user.type(screen.getByRole('textbox', { name: /Amount/ }), '25000')
  await user.type(screen.getByRole('combobox', { name: /Description/ }), 'Lunch')
  await user.click(screen.getByRole('button', { name: 'Save expense' }))
  await waitFor(() => expect(saved).toEqual(['cash']))
})

it('creates a category inline and uses it for the expense', async () => {
  const added: string[] = []
  const saved: string[] = []
  setup({
    addCategory: async (category) => { added.push(category.name) },
    saveTransaction: async (transaction) => { saved.push(transaction.categoryId) },
  })
  const user = userEvent.setup()
  render(<TransactionForm open onClose={vi.fn()} />)
  await user.click(screen.getByRole('button', { name: 'New category' }))
  await user.type(screen.getByRole('textbox', { name: /Category name/ }), 'Pets')
  await user.click(screen.getByRole('button', { name: 'Add category' }))
  await waitFor(() => expect(added).toEqual(['Pets']))
  await waitFor(() => expect(screen.queryByRole('textbox', { name: /Category name/ })).not.toBeInTheDocument())
})

it('sets the chosen account as the default when asked', async () => {
  setup({ saveTransaction: async () => {} })
  const user = userEvent.setup()
  render(<TransactionForm open onClose={vi.fn()} />)
  await user.type(screen.getByRole('textbox', { name: /Amount/ }), '25000')
  await user.type(screen.getByRole('combobox', { name: /Description/ }), 'Lunch')
  await user.click(screen.getByRole('combobox', { name: /^Paid from/ }))
  await user.click(await screen.findByRole('option', { name: /Cash/ }))
  await user.click(await screen.findByRole('switch', { name: /default account/i }))
  await user.click(screen.getByRole('button', { name: 'Save expense' }))
  await waitFor(() => expect(useSettingsStore.getState().defaultPaidFromAssetId).toBe('cash'))
})
