import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { calculateOverview, createSampleSnapshot } from '@kinsen/budget-domain'
import { localToday } from '../../shared/format/date'
import { useBudgetStore } from '../../shared/state/budget-store'
import { ReportsPage } from './ReportsPage'

const downloads: { filename: string; blob: Blob }[] = []
vi.mock('../export/export-pdf', async (original) => {
  const real = await original<typeof import('../export/export-pdf')>()
  return { ...real, downloadBlob: (blob: Blob, filename: string) => { downloads.push({ blob, filename }) } }
})

const readBlob = (blob: Blob) => new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(blob) })

class StubObserver { observe() {} unobserve() {} disconnect() {} }

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', StubObserver)
  downloads.length = 0
  const snapshot = createSampleSnapshot(localToday())
  useBudgetStore.setState({ status: 'ready', snapshot, overview: calculateOverview(snapshot, localToday()) })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useBudgetStore.setState(useBudgetStore.getInitialState(), true)
})

const renderPage = () => render(<MemoryRouter><main><ReportsPage /></main></MemoryRouter>)

describe('ReportsPage', () => {
  it('shows summary tiles, category bars and largest expenses', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: 'Reports', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Spent in range')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Spending by category' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Largest expenses' })).toBeInTheDocument()
  })

  it('shows an empty state when the range has no spending', () => {
    const snapshot = { ...createSampleSnapshot(localToday()), transactions: [] }
    useBudgetStore.setState({ snapshot, overview: calculateOverview(snapshot, localToday()) })
    renderPage()
    expect(screen.getByText('No spending in this range')).toBeInTheDocument()
  })

  it('downloads a CSV of the transactions in range', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Export' }))
    await user.click(await screen.findByRole('menuitem', { name: /^Transactions\b.*One row/ }))
    await waitFor(() => expect(downloads).toHaveLength(1))
    expect(downloads[0]!.filename).toMatch(/^kinsen-transactions-csv-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(downloads[0]!.blob.type).toBe('text/csv;charset=utf-8')
    expect(await readBlob(downloads[0]!.blob)).toContain('Date,Time,Description,Category,Amount (IDR)')
    expect(screen.getByText(/Saved kinsen-transactions-csv/)).toBeInTheDocument()
  })

  it('downloads the report as a PDF', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Export' }))
    await user.click(await screen.findByRole('menuitem', { name: /Report summary/ }))
    await waitFor(() => expect(downloads).toHaveLength(1))
    expect(downloads[0]!.blob.type).toBe('application/pdf')
  })

  it('groups the export actions by format in one menu', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Export' }))
    const names = (await screen.findAllByRole('menuitem')).map((item) => item.textContent ?? '')
    expect(names).toHaveLength(4)
    expect(names[0]).toMatch(/Report summary/)
    expect(names[1]).toMatch(/Transactions list/)
    expect(names[2]).toMatch(/^Transactions/)
    expect(names[3]).toMatch(/Categories/)
  })
})
