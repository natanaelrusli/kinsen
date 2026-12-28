import userEvent from '@testing-library/user-event'
import { cleanup, render, screen } from '@testing-library/react'
import { calculateOverview, createSampleSnapshot, parseBankNotification } from '@kinsen/budget-domain'
import type { DateOnly, Transaction } from '@kinsen/budget-domain'
import { useAssetStore } from '../../shared/state/asset-store'
import { useBudgetStore } from '../../shared/state/budget-store'
import { useSettingsStore } from '../../shared/state/settings-store'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TransactionForm } from './TransactionForm'

const today = '2026-11-19' as DateOnly
afterEach(() => { cleanup(); useSettingsStore.setState({ defaultPaidFromAssetId: null }) })

beforeEach(() => {
  const snapshot = createSampleSnapshot(today)
  useBudgetStore.setState({ status: 'ready', snapshot, overview: calculateOverview(snapshot, today), runMutation: vi.fn() })
  useAssetStore.setState({ status: 'ready', data: { assets: [], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] } })
})

const inPeriod = 'Transaksi Berhasil\nTanggal: 18 Nov 2026 14:32:10 WIB\nMerchant: KOPI KENANGAN\nNominal: IDR 45.000,00\nSaldo: IDR 3.412.000,00'
const outOfPeriod = 'Transaksi Berhasil\nTanggal: 05 Okt 2026 14:32:10 WIB\nMerchant: KOPI KENANGAN\nNominal: IDR 45.000,00\nSaldo: IDR 3.412.000,00'

async function paste(text: string) {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Paste bank notification' }))
  await user.click(screen.getByRole('textbox', { name: /Notification text/ }))
  await user.paste(text)
  await user.click(screen.getByRole('button', { name: 'Fill form' }))
}

it('fills the amount, description and date from a pasted notification', async () => {
  const parsed = parseBankNotification(inPeriod, today)
  expect(parsed).toEqual({ amount: 45000, date: '2026-11-18', description: 'KOPI KENANGAN' })
  expect(parsed.description).toBeTruthy()
  render(<TransactionForm open onClose={vi.fn()} />)
  await paste(inPeriod)
  expect(screen.getByRole('textbox', { name: /Amount/ })).toHaveValue('45,000')
  expect(screen.getByRole('combobox', { name: /Description/ })).toHaveValue(parsed.description)
  expect(screen.queryByRole('textbox', { name: /Notification text/ })).not.toBeInTheDocument()
  expect(screen.queryByText(/outside this budget period/)).not.toBeInTheDocument()
})

it('explains when nothing can be read and leaves the form empty', async () => {
  render(<TransactionForm open onClose={vi.fn()} />)
  await paste('hello there, nothing useful here')
  expect(await screen.findByText(/We couldn't find an amount, date or merchant/)).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: /Notification text/ })).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: /Description/ })).toHaveValue('')
})

it('is not offered when editing an existing expense', () => {
  const initial: Transaction = { id: 't1', description: 'Lunch', categoryId: useBudgetStore.getState().snapshot!.categories[0]!.id, amount: 20000, date: today }
  render(<TransactionForm open initial={initial} onClose={vi.fn()} />)
  expect(screen.queryByRole('button', { name: 'Paste bank notification' })).not.toBeInTheDocument()
})

it('ignores a parsed date outside the budget period but still applies the amount', async () => {
  expect(parseBankNotification(outOfPeriod, today).date).toBe('2026-10-05')
  render(<TransactionForm open onClose={vi.fn()} />)
  const dateBefore = (screen.getByLabelText(/^Date/) as HTMLInputElement).value
  await paste(outOfPeriod)
  expect(screen.getByRole('textbox', { name: /Amount/ })).toHaveValue('45,000')
  expect((screen.getByLabelText(/^Date/) as HTMLInputElement).value).toBe(dateBefore)
  expect(await screen.findByText(/5 Oct 2026 is outside this budget period/)).toHaveAttribute('role', 'status')
})
