import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Stack } from '@astryxdesign/core/Stack'
import { Heading, Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { parseBackup, summarizeBackup, type BackupSummary, type KinsenBackup } from '@kinsen/budget-domain'
import { FormDialog } from '../../shared/components/FormDialog'
import { Icon } from '../../shared/components/Icon'
import { formatDate, localToday } from '../../shared/format/date'
import { useAssetStore } from '../../shared/state/asset-store'
import { useBudgetStore } from '../../shared/state/budget-store'
import { applyBackup, backupFilename, backupRestoreProblem, canRestore, sameBackupData, collectBackup, downloadBackup, readLastBackupAt, safetyBackupFilename } from './backup-service'

export const restorePhrase = 'RESTORE MY DATA'
const maxFileBytes = 20 * 1024 * 1024
const staleAfterDays = 30
const dayMs = 24 * 60 * 60 * 1000

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const longDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

function summaryLine(summary: BackupSummary): string {
  return [plural(summary.transactions, 'transaction'), plural(summary.assets, 'account'), plural(summary.electricityReadings, 'PLN reading')].join(' · ')
}

function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'))
    reader.readAsText(file)
  })
}

type Picked = { fileName: string; backup: KinsenBackup; summary: BackupSummary; warnings: string[]; problem: string | null }

/** Download all your data as one JSON file, or replace everything with a file you downloaded earlier. */
export function BackupSettings() {
  const syncStatus = useBudgetStore((state) => state.syncStatus)
  const saving = useBudgetStore((state) => state.saving)
  const assetsSaving = useAssetStore((state) => state.saving)
  const [liveSummary, setLiveSummary] = useState<BackupSummary | null>(null)
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(readLastBackupAt)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  // Set once a restore step failed after the restore started: the dialog stays open and offers a retry.
  const [stoppedStep, setStoppedStep] = useState<string | null>(null)
  const [safety, setSafety] = useState<{ backup: KinsenBackup; filename: string; warning: string | null } | null>(null)
  const [safetyError, setSafetyError] = useState<string | null>(null)
  const [safetyDownloaded, setSafetyDownloaded] = useState(false)
  const [safetyConfirmed, setSafetyConfirmed] = useState(false)
  const [backupWarning, setBackupWarning] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    let cancelled = false
    void collectBackup().then((backup) => { if (!cancelled) setLiveSummary(summarizeBackup(backup)) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [])

  // Re-evaluated on every render and whenever sync state changes.
  void syncStatus; void saving; void assetsSaving
  const restoreCheck = canRestore()
  const lastBackupAge = lastBackupAt ? Date.now() - Date.parse(lastBackupAt) : null
  // Closing or reloading the page in the middle of a restore could leave data half replaced.
  useEffect(() => {
    if (!busy) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])

  const lastBackupStale = lastBackupAge !== null && lastBackupAge > staleAfterDays * dayMs

  async function download() {
    setDownloadError(null)
    setBackupWarning(null)
    try {
      const backup = await collectBackup()
      // The file is saved either way; a warning says when it would not restore cleanly.
      const problem = backupRestoreProblem(backup)
      downloadBackup(backup, backupFilename('kinsen-backup', new Date()))
      setBackupWarning(problem ? `This backup file may not restore cleanly: ${problem}` : null)
      setLiveSummary(summarizeBackup(backup))
      setLastBackupAt(readLastBackupAt())
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : 'The backup could not be created.')
    }
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setPicked(null)
    setFileError(null)
    setRestoreError(null)
    if (file.size > maxFileBytes) { setFileError('This file is too large (over 20 MB), so it cannot be a Kinsen backup.'); return }
    try {
      const result = parseBackup(await readFileText(file), localToday())
      if (!result.ok) { setFileError(result.error); return }
      setPicked({ fileName: file.name, backup: result.backup, summary: result.summary, warnings: result.warnings, problem: backupRestoreProblem(result.backup) })
    } catch {
      setFileError('This file could not be read.')
    }
  }

  function openDialog() {
    setConfirmation('')
    setRestoreError(null)
    setStoppedStep(null)
    setSafety(null)
    setSafetyError(null)
    setSafetyDownloaded(false)
    setSafetyConfirmed(false)
    setDialogOpen(true)
    // Collected now so the download below runs straight from the click, while the browser still allows it.
    void collectBackup().then(useSafetyCopy).catch((error) => setSafetyError(`Your current data could not be read for the safety copy, so nothing was changed. ${error instanceof Error ? error.message : ''}`.trim()))
  }

  function useSafetyCopy(backup: KinsenBackup) {
    const problem = backupRestoreProblem(backup)
    setSafety({ backup, filename: safetyBackupFilename(new Date()), warning: problem ? `This safety file may not restore cleanly: ${problem}. It is still saved as a record of your data.` : null })
  }

  function closeDialog() {
    if (busy || stoppedStep) return
    setDialogOpen(false)
    setConfirmation('')
    setRestoreError(null)
  }

  function saveSafetyCopy() {
    if (!safety) return
    try {
      downloadBackup(safety.backup, safety.filename)
      setSafetyDownloaded(true)
      setSafetyError(null)
    } catch (error) {
      setSafetyError(`The safety file could not be saved: ${error instanceof Error ? error.message : 'unknown problem'}. Try again.`)
    }
  }

  async function restore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!picked || busy || !safetyConfirmed || confirmation !== restorePhrase) return
    // A stopped restore is retried even though sync state may be unsettled; a fresh one needs everything in order.
    if (!stoppedStep) {
      const allowed = canRestore()
      if (!allowed.ok) { setRestoreError(`${allowed.reason ?? 'Restoring is not available right now.'} Nothing was changed.`); return }
    } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setRestoreError('You are offline. Reconnect, then press Retry restore.')
      return
    }
    setBusy(true)
    setRestoreError(null)
    try {
      // The safety file was made when the dialog opened; anything changed since is not in it.
      if (!stoppedStep && safety) {
        let current: KinsenBackup
        try { current = await collectBackup() } catch (error) {
          setRestoreError(`Your current data could not be read, so nothing was changed. ${error instanceof Error ? error.message : ''}`.trim())
          setBusy(false)
          return
        }
        if (!sameBackupData(safety.backup, current)) {
          useSafetyCopy(current)
          setSafetyDownloaded(false)
          setSafetyConfirmed(false)
          setRestoreError('Your data changed since the safety copy was made. Save a new safety copy, then continue.')
          setBusy(false)
          return
        }
      }
      await applyBackup(picked.backup)
    } catch (error) {
      const step = (error as { step?: unknown }).step
      if (typeof step === 'string') setStoppedStep(step)
      setRestoreError(error instanceof Error ? error.message : 'The restore failed.')
      setBusy(false)
    }
  }

  const summary = picked?.summary
  return (
    <Stack gap={6}>
      <Stack className="settings-group" gap={3}>
        <Heading level={3}>Download backup</Heading>
        <Text>Saves one JSON file with your budget, transactions, assets, liabilities, PLN readings, subscriptions and preferences. Nothing is uploaded.</Text>
        <Text type="supporting">Keep this file private: it contains your financial data in plain text.</Text>
        <Button label="Download backup" variant="primary" isDisabled={busy} icon={<Icon name="receipt" aria-hidden="true" size={17} />} onClick={() => void download()} />
        {liveSummary && <Text type="supporting">{summaryLine(liveSummary)}</Text>}
        <Text type="supporting">{lastBackupAt ? `Last backup: ${longDate(lastBackupAt)}` : 'You haven’t downloaded a backup yet'}</Text>
        {lastBackupStale && <Text type="supporting">It has been over a month. A fresh backup keeps your latest changes safe.</Text>}
        {downloadError && <p className="form-error" role="alert">{downloadError}</p>}
        {backupWarning && <p className="form-error" role="status">{backupWarning}</p>}
      </Stack>

      <Stack className="settings-group" gap={3}>
        <Heading level={3}>Restore from a backup</Heading>
        <Text>Pick a backup file you downloaded from Kinsen. You will see what it contains before anything changes.</Text>
        <input ref={fileInput} type="file" accept="application/json,.json" hidden aria-label="Backup file" data-testid="backup-file-input" onChange={(event) => void chooseFile(event)} />
        <Button label="Choose backup file…" variant="secondary" isDisabled={busy || !restoreCheck.ok} onClick={() => fileInput.current?.click()} />
        {!restoreCheck.ok && <Text type="supporting" role="status">{restoreCheck.reason}</Text>}
        {fileError && <p className="form-error" role="alert">{fileError}</p>}
        {picked && summary && (
          <Stack className="settings-preview-card" gap={2} aria-label="Backup preview">
            <Text className="settings-preview-label">Backup preview</Text>
            <Text>{picked.fileName}</Text>
            <Text type="supporting">Exported {longDate(summary.exportedAt)}</Text>
            <Text type="supporting">
              {[plural(summary.transactions, 'transaction'), plural(summary.categories, 'category', 'categories'), plural(summary.plannedExpenses, 'planned expense'), plural(summary.assets, 'account'), plural(summary.liabilities, 'liability', 'liabilities'), plural(summary.electricityReadings, 'PLN reading'), plural(summary.subscriptions, 'subscription')].join(' · ')}
            </Text>
            <Text type="supporting">{summary.periodStart && summary.periodEnd ? `Budget period: ${formatDate(summary.periodStart)} to ${formatDate(summary.periodEnd)}` : 'This backup has no budget period.'}</Text>
            <Text type="supporting">Backup files do not say whose account they came from, so only restore a file you made yourself.</Text>
            {summary.isSampleBudget && <Text type="supporting">This backup contains the sample budget, not your own numbers.</Text>}
            {picked.warnings.length > 0 && (
              <Stack gap={1} role="status" aria-label="Backup warnings">
                {picked.warnings.map((warning) => <Text key={warning} type="supporting">{warning}</Text>)}
              </Stack>
            )}
            {picked.problem
              ? <p className="form-error" role="alert">{picked.problem} Your data was not changed.</p>
              : <Button label="Replace my data…" variant="destructive" className="button button-danger" isDisabled={busy || !restoreCheck.ok} onClick={openDialog} />}
          </Stack>
        )}
      </Stack>

      <FormDialog open={dialogOpen} title="Replace all your data?" description="Restoring a backup cannot be undone." mobileHeight="tall" onClose={closeDialog}>
        <form className="form-stack" onSubmit={(event) => void restore(event)}>
          <p className="account-confirmation-copy">
            This replaces your budget, assets (accounts, liabilities and their history), PLN readings, subscriptions and preferences on this device and on the server; your other devices see them after their next sync. Notifications stay off until you turn them back on in this browser.
          </p>
          <Stack gap={2} aria-label="Step 1: save a safety copy">
            <Heading level={4}>Step 1. Save a safety copy of your current data</Heading>
            <Text type="supporting">{safety ? `File name: ${safety.filename}` : safetyError ? '' : 'Preparing your safety copy…'}</Text>
            <Button label={safetyDownloaded ? 'Save safety copy again' : 'Save safety copy'} variant="secondary" type="button" isDisabled={!safety || busy} onClick={saveSafetyCopy} />
            {safety?.warning && <p className="form-error" role="status">{safety.warning}</p>}
            {safetyError && <p className="form-error" role="alert">{safetyError}</p>}
            <CheckboxInput label="I saved the safety file and know where it is" value={safetyConfirmed} onChange={setSafetyConfirmed} isDisabled={!safetyDownloaded || busy || stoppedStep !== null} />
          </Stack>
          <Stack gap={2} aria-label="Step 2: confirm">
            <Heading level={4}>Step 2. Confirm</Heading>
            <TextInput label={`Type ${restorePhrase} to confirm`} value={confirmation} onChange={setConfirmation} autoComplete="off" isDisabled={busy || !safetyConfirmed || stoppedStep !== null} />
          </Stack>
          {busy && <Text type="supporting" role="status">Restoring…</Text>}
          {stoppedStep && (
            <p className="form-error" role="alert">
              Restore stopped while restoring {stoppedStep}. Don’t close this page. Press Retry restore to continue — each step safely replaces data, so retrying is OK. Your safety file has your previous data. If retrying keeps failing, reload the page and choose the backup file again.
            </p>
          )}
          {restoreError && <p className="form-error" role="alert">{restoreError}</p>}
          <Stack as="div" className="form-actions">
            {stoppedStep && <Button label="Reload page" variant="ghost" className="button button-outline" type="button" onClick={() => window.location.reload()} isDisabled={busy} />}
            {!stoppedStep && <Button label="Cancel" variant="ghost" className="button button-outline" type="button" onClick={closeDialog} isDisabled={busy} />}
            <Button
              label={busy ? 'Restoring…' : stoppedStep ? 'Retry restore' : 'Replace my data'}
              variant="destructive"
              className="button button-danger"
              type="submit"
              isDisabled={busy || !safetyConfirmed || confirmation !== restorePhrase}
              isLoading={busy}
            />
          </Stack>
        </form>
      </FormDialog>
    </Stack>
  )
}
