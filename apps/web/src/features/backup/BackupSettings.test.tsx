import userEvent from '@testing-library/user-event'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBackup, createSampleSnapshot, type AssetData } from '@kinsen/budget-domain'

const calls: string[] = []
const mocks = vi.hoisted(() => ({
  collectBackup: vi.fn(),
  downloadBackup: vi.fn(),
  applyBackup: vi.fn(),
  canRestore: vi.fn(),
  readLastBackupAt: vi.fn(),
  backupRestoreProblem: vi.fn(),
  sameBackupData: vi.fn(),
}))
vi.mock('./backup-service', () => ({
  ...mocks,
  backupFilename: () => 'kinsen-backup-2026-12-03.json',
  safetyBackupFilename: () => 'kinsen-before-restore-test.json',
}))

import { BackupSettings } from './BackupSettings'

const today = '2026-12-03'
const assets: AssetData = { assets: [], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] }
const backup = () => createBackup({ budget: createSampleSnapshot(today), assets, electricity: [], subscriptions: [], preferences: { colorMode: 'dark' } }, new Date('2026-12-01T10:00:00Z'))
const validFile = () => new File([JSON.stringify(backup())], 'mine.json', { type: 'application/json' })

function pick(file: File) {
  const input = screen.getByTestId('backup-file-input') as HTMLInputElement
  fireEvent.change(input, { target: { files: [file] } })
}

beforeEach(() => {
  calls.length = 0
  mocks.collectBackup.mockImplementation(async () => backup())
  mocks.downloadBackup.mockImplementation((_backup: unknown, name: string) => { calls.push(`download:${name}`) })
  mocks.applyBackup.mockImplementation(async () => { calls.push('apply') })
  mocks.canRestore.mockReturnValue({ ok: true })
  mocks.readLastBackupAt.mockReturnValue(null)
  mocks.backupRestoreProblem.mockReturnValue(null)
  mocks.sameBackupData.mockImplementation((a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b))
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('BackupSettings', () => {
  it('shows a live summary and the last backup state', async () => {
    mocks.readLastBackupAt.mockReturnValue('2026-12-03T08:00:00Z')
    render(<BackupSettings />)
    expect(await screen.findByText(/transactions? · .* accounts? · 0 PLN readings/)).toBeInTheDocument()
    expect(screen.getByText(/Last backup: 3 Dec 2026/)).toBeInTheDocument()
  })

  it('says so when no backup was downloaded yet, and nudges when the last one is old', () => {
    const { unmount } = render(<BackupSettings />)
    expect(screen.getByText('You haven’t downloaded a backup yet')).toBeInTheDocument()
    unmount()
    mocks.readLastBackupAt.mockReturnValue('2020-01-01T00:00:00Z')
    render(<BackupSettings />)
    expect(screen.getByText(/over a month/i)).toBeInTheDocument()
  })

  it('downloads a backup', async () => {
    render(<BackupSettings />)
    await userEvent.click(screen.getByRole('button', { name: 'Download backup' }))
    await waitFor(() => expect(mocks.downloadBackup).toHaveBeenCalledTimes(1))
    expect(calls).toEqual(['download:kinsen-backup-2026-12-03.json'])
  })

  it('shows an inline error for an invalid file and changes nothing', async () => {
    render(<BackupSettings />)
    pick(new File(['{"nope":true}'], 'bad.json', { type: 'application/json' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/not a Kinsen backup/i)
    expect(screen.queryByRole('button', { name: 'Replace my data…' })).not.toBeInTheDocument()
    expect(mocks.applyBackup).not.toHaveBeenCalled()
    expect(mocks.downloadBackup).not.toHaveBeenCalled()
  })

  it('rejects files over 20 MB before reading them', async () => {
    render(<BackupSettings />)
    const big = new File(['x'], 'big.json', { type: 'application/json' })
    Object.defineProperty(big, 'size', { value: 21 * 1024 * 1024 })
    pick(big)
    expect(await screen.findByRole('alert')).toHaveTextContent(/over 20 MB/i)
  })

  it('previews a valid file', async () => {
    render(<BackupSettings />)
    pick(validFile())
    expect(await screen.findByLabelText('Backup preview')).toBeInTheDocument()
    expect(screen.getByText(/Exported 1 Dec 2026/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Replace my data…' })).toBeEnabled()
  })

  async function openDialog() {
    render(<BackupSettings />)
    pick(validFile())
    await userEvent.click(await screen.findByRole('button', { name: 'Replace my data…' }))
  }
  const confirmButton = () => screen.getByRole('button', { name: /^(Replace my data|Retry restore)$/ })
  async function completeSteps() {
    await userEvent.click(await screen.findByRole('button', { name: 'Save safety copy' }))
    await userEvent.click(screen.getByRole('checkbox', { name: /I saved the safety file/ }))
    await userEvent.type(screen.getByLabelText(/Type RESTORE MY DATA to confirm/), 'RESTORE MY DATA')
  }

  it('gates step 2 behind saving the safety file, then applies only after both steps', async () => {
    await openDialog()
    expect(screen.getByText(/File name: kinsen-before-restore-test\.json/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /I saved the safety file/ })).toBeDisabled()
    expect(screen.getByLabelText(/Type RESTORE MY DATA to confirm/)).toBeDisabled()
    expect(confirmButton()).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Save safety copy' }))
    expect(calls).toEqual(['download:kinsen-before-restore-test.json'])
    const checkbox = screen.getByRole('checkbox', { name: /I saved the safety file/ })
    expect(checkbox).toBeEnabled()
    await userEvent.click(checkbox)
    const field = screen.getByLabelText(/Type RESTORE MY DATA to confirm/)
    await userEvent.type(field, 'restore my data')
    expect(confirmButton()).toBeDisabled()
    await userEvent.clear(field)
    await userEvent.type(field, 'RESTORE MY DATA')
    expect(confirmButton()).toBeEnabled()
    expect(mocks.applyBackup).not.toHaveBeenCalled()
    await userEvent.click(confirmButton())
    await waitFor(() => expect(mocks.applyBackup).toHaveBeenCalledTimes(1))
    expect(calls).toEqual(['download:kinsen-before-restore-test.json', 'apply'])
  })

  it('states exactly what is replaced where and never claims the safety file was downloaded', async () => {
    await openDialog()
    expect(screen.getByText(/on this device and on the server/)).toBeInTheDocument()
    expect(screen.getByText(/subscriptions and preferences on this device and on the server/)).toBeInTheDocument()
    expect(screen.getByText(/Notifications stay off until you turn them back on in this browser/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/was downloaded/i)
  })

  it('re-checks canRestore right before applying and aborts without changes', async () => {
    await openDialog()
    await completeSteps()
    mocks.canRestore.mockReturnValue({ ok: false, reason: 'Some changes are still waiting to be sent to the server.' })
    await userEvent.click(confirmButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(/still waiting.*Nothing was changed/)
    expect(mocks.applyBackup).not.toHaveBeenCalled()
  })

  it('keeps the dialog open after a failed step and retries with the same backup', async () => {
    mocks.applyBackup.mockRejectedValueOnce(Object.assign(new Error('Restoring your assets failed: server down'), { step: 'your assets' }))
    await openDialog()
    await completeSteps()
    await userEvent.click(confirmButton())
    const alerts = await screen.findAllByRole('alert')
    expect(alerts.map((alert) => alert.textContent).join(' ')).toContain('Restore stopped while restoring your assets. Don’t close this page. Press Retry restore to continue')
    expect(alerts.map((alert) => alert.textContent).join(' ')).toContain('Your safety file has your previous data.')
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeEnabled()
    mocks.canRestore.mockReturnValue({ ok: false, reason: 'not synced after the reset' })
    await userEvent.click(screen.getByRole('button', { name: 'Retry restore' }))
    await waitFor(() => expect(mocks.applyBackup).toHaveBeenCalledTimes(2))
    expect(mocks.applyBackup.mock.calls[1]![0]).toBe(mocks.applyBackup.mock.calls[0]![0])
  })

  it('does not apply when data changed since the safety copy: unticks, explains and regenerates the copy', async () => {
    await openDialog()
    await completeSteps()
    const changed = backup()
    changed.budget.transactions = changed.budget.transactions.slice(1)
    mocks.collectBackup.mockResolvedValue(changed)
    await userEvent.click(confirmButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Your data changed since the safety copy was made. Save a new safety copy, then continue.')
    expect(mocks.applyBackup).not.toHaveBeenCalled()
    expect(screen.getByRole('checkbox', { name: /I saved the safety file/ })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /I saved the safety file/ })).toBeDisabled()
    // The next click saves the regenerated copy (the changed data).
    await userEvent.click(screen.getByRole('button', { name: 'Save safety copy' }))
    expect(mocks.downloadBackup.mock.calls.at(-1)![0]).toBe(changed)
    expect(screen.getByRole('checkbox', { name: /I saved the safety file/ })).toBeEnabled()
  })

  it('shows a restore problem in the preview and does not offer the destructive button', async () => {
    mocks.backupRestoreProblem.mockReturnValue('The server cannot accept the budget in this backup: x.')
    render(<BackupSettings />)
    pick(validFile())
    expect(await screen.findByLabelText('Backup preview')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/server cannot accept the budget.*Your data was not changed/)
    expect(screen.queryByRole('button', { name: 'Replace my data…' })).not.toBeInTheDocument()
  })

  it('registers beforeunload only while a restore runs', async () => {
    let fail!: (error: Error) => void
    mocks.applyBackup.mockImplementation(() => new Promise<void>((_resolve, reject) => { fail = reject }))
    const add = vi.spyOn(window, 'addEventListener'); const remove = vi.spyOn(window, 'removeEventListener')
    await openDialog()
    await completeSteps()
    expect(add.mock.calls.some(([type]) => type === 'beforeunload')).toBe(false)
    await userEvent.click(confirmButton())
    await waitFor(() => expect(add.mock.calls.some(([type]) => type === 'beforeunload')).toBe(true))
    expect(remove.mock.calls.some(([type]) => type === 'beforeunload')).toBe(false)
    fail(Object.assign(new Error('boom'), { step: 'your assets' }))
    await waitFor(() => expect(remove.mock.calls.some(([type]) => type === 'beforeunload')).toBe(true))
  })

  it('warns when the safety file may not restore but still allows saving it', async () => {
    render(<BackupSettings />)
    pick(validFile())
    await userEvent.click(await screen.findByRole('button', { name: 'Replace my data…' }))
    mocks.backupRestoreProblem.mockReturnValue('a subscription points at a missing category')
    // The warning is computed for the safety copy collected when the dialog opens.
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: 'Replace my data…' }))
    expect(await screen.findByText(/may not restore cleanly: a subscription points at a missing category/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save safety copy' }))
    expect(calls).toEqual(['download:kinsen-before-restore-test.json'])
  })

  it('does not let the restore proceed when the safety copy cannot be prepared', async () => {
    mocks.collectBackup.mockResolvedValueOnce(backup()).mockRejectedValueOnce(new Error('disk full'))
    await openDialog()
    expect(await screen.findByRole('alert')).toHaveTextContent(/nothing was changed/i)
    expect(screen.getByRole('button', { name: 'Save safety copy' })).toBeDisabled()
    expect(mocks.applyBackup).not.toHaveBeenCalled()
  })

  it('warns after downloading a backup that would not restore, but still saves it', async () => {
    mocks.backupRestoreProblem.mockReturnValue('bad subscription')
    render(<BackupSettings />)
    await userEvent.click(screen.getByRole('button', { name: 'Download backup' }))
    expect(await screen.findByText(/This backup file may not restore cleanly: bad subscription/)).toBeInTheDocument()
    expect(mocks.downloadBackup).toHaveBeenCalledTimes(1)
  })

  it('shows the privacy line and the account-identity note', async () => {
    render(<BackupSettings />)
    expect(screen.getByText(/Keep this file private: it contains your financial data in plain text/)).toBeInTheDocument()
    pick(validFile())
    expect(await screen.findByText(/do not say whose account they came from/)).toBeInTheDocument()
  })

  it('disables the file chooser with the reason when restoring is not allowed', () => {
    mocks.canRestore.mockReturnValue({ ok: false, reason: 'Wait for sync to finish' })
    render(<BackupSettings />)
    expect(screen.getByRole('button', { name: 'Choose backup file…' })).toBeDisabled()
    expect(screen.getByText('Wait for sync to finish')).toBeInTheDocument()
  })
})
