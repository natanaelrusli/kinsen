import { createBackup, parseBackup, serverBudgetProblem, type KinsenBackup } from '@kinsen/budget-domain'
import { localToday } from '../../shared/format/date'
import { budgetRepository } from '../../infrastructure/repositories/api-budget-repository'
import { assetRepository, electricityRepository } from '../../infrastructure/repositories/dexie-budget-repository'
import { hasUnsyncedAssetChanges, isAssetSyncInFlight, useAssetStore } from '../../shared/state/asset-store'
import { useBudgetStore } from '../../shared/state/budget-store'
import { hasUnsyncedElectricityChanges, isElectricitySyncInFlight, useElectricityStore } from '../../shared/state/electricity-store'
import { defaultPreferences, preferencesSync, useSettingsStore } from '../../shared/state/settings-store'
import { readSubscriptions } from '../subscriptions/subscription-storage'
import { subscriptionSync, useSubscriptionStore } from '../subscriptions/subscription-store'

export const lastBackupStorageKey = 'kinsen-last-backup'

const pad = (value: number) => String(value).padStart(2, '0')
const localDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/** `<prefix>-YYYY-MM-DD.json` using the local date. */
export function backupFilename(prefix: string = 'kinsen-backup', date: Date = new Date()): string {
  return `${prefix}-${localDate(date)}.json`
}

/** Safety backups made right before a restore carry the time too, so two on the same day never collide. */
export function safetyBackupFilename(date: Date = new Date()): string {
  return `kinsen-before-restore-${localDate(date)}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.json`
}

/** Saved preference fields only: no store functions, no persistence status, no bank-email config, reminder ids or nav pane state. */
function currentPreferences(): Record<string, unknown> {
  const state = useSettingsStore.getState() as unknown as Record<string, unknown>
  return Object.fromEntries(Object.keys(defaultPreferences).map((key) => [key, state[key]]))
}

export async function collectBackup(now: Date = new Date()): Promise<KinsenBackup> {
  const [budget, assets, electricity] = await Promise.all([
    budgetRepository.getSnapshot(),
    assetRepository.getAssetData(),
    electricityRepository.getObservations(),
  ])
  return createBackup({ budget, assets, electricity, subscriptions: readSubscriptions(), preferences: currentPreferences() }, now)
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function downloadBackup(backup: KinsenBackup, filename: string): void {
  downloadBlob(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }), filename)
  try { window.localStorage.setItem(lastBackupStorageKey, new Date().toISOString()) } catch { /* storage unavailable */ }
}

export function readLastBackupAt(): string | null {
  try { return window.localStorage.getItem(lastBackupStorageKey) } catch { return null }
}

export function canRestore(): { ok: boolean; reason?: string } {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'You are offline. Connect to the internet to restore a backup.' }
  const { syncStatus, saving } = useBudgetStore.getState()
  switch (syncStatus) {
    case 'ACCOUNT_MISMATCH': return { ok: false, reason: 'This budget is linked to a different account, so it cannot be restored here.' }
    case 'NEEDS_DECISION': return { ok: false, reason: 'Your device and the server have different budgets. Resolve that first, then try again.' }
    case 'ERROR': return { ok: false, reason: 'The last sync failed. Check your connection, reopen Kinsen, then try again.' }
    case 'LOCAL': return { ok: false, reason: 'Kinsen can’t reach the server right now, so a restore could not be saved there. Check your connection and try again.' }
    case 'PENDING': return { ok: false, reason: 'Some changes are still waiting to be sent to the server. Wait for them to sync, then try again.' }
    case 'SYNCING': return { ok: false, reason: 'Kinsen is syncing right now. Wait for sync to finish, then try again.' }
    default: break
  }
  if (saving) return { ok: false, reason: 'Wait for the current save to finish.' }
  if (isAssetSyncInFlight()) return { ok: false, reason: 'Assets are syncing right now. Wait for sync to finish, then try again.' }
  if (hasUnsyncedAssetChanges()) return { ok: false, reason: 'Your asset changes haven’t synced yet. Wait for sync, then try again.' }
  if (isElectricitySyncInFlight()) return { ok: false, reason: 'PLN readings are syncing right now. Wait for sync to finish, then try again.' }
  if (hasUnsyncedElectricityChanges()) return { ok: false, reason: 'Your PLN reading changes haven’t synced yet. Wait for sync, then try again.' }
  if (subscriptionSync.isSyncing() || preferencesSync.isSyncing()) return { ok: false, reason: 'Subscriptions and preferences are syncing right now. Wait for sync to finish, then try again.' }
  if (subscriptionSync.hasUnsyncedChanges()) return { ok: false, reason: 'Your subscription changes haven’t synced yet. Wait for sync, then try again.' }
  return { ok: true }
}

/** The API accepts request bodies up to 4 MB; keep a margin. */
export const maxUploadBytes = 3.5 * 1024 * 1024
const byteLength = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

/** Returns a message when the budget or asset section is too big for the server to accept, so nothing is touched. */
export function restoreSizeProblem(backup: KinsenBackup): string | null {
  const budget = byteLength(backup.budget)
  const assets = byteLength(backup.assets)
  if (budget <= maxUploadBytes && assets <= maxUploadBytes) return null
  const which = budget > maxUploadBytes ? 'budget' : 'assets'
  return `The ${which} in this backup is too large for the server to accept (limit about 3.5 MB), so it cannot be restored. Nothing was changed.`
}

/** Returns why this backup would not restore cleanly (the same checks a restore runs, including what the server accepts), or null. */
export function backupRestoreProblem(backup: KinsenBackup): string | null {
  const result = parseBackup(JSON.stringify(backup), localToday())
  return result.ok ? restoreSizeProblem(backup) ?? serverBudgetProblem(backup.budget) : result.error
}

/** True when both backups hold the same data (the export time is ignored). */
export function sameBackupData(left: KinsenBackup, right: KinsenBackup): boolean {
  const data = ({ budget, assets, electricity, subscriptions, preferences }: KinsenBackup) => JSON.stringify({ budget, assets, electricity, subscriptions, preferences })
  return data(left) === data(right)
}

/** Thrown before anything is changed. */
export class RestoreRefusedError extends Error {}
/** Thrown when a step fails after the restore started; `step` names it. */
export class RestoreStepError extends Error {
  constructor(readonly step: string, detail: string) {
    super(`Restoring ${step} failed: ${detail}`)
  }
}

/** Notifications need this browser's permission, so they stay off until re-enabled here; the default account must exist in the restored assets. */
export function preferencesForRestore(backup: KinsenBackup): Record<string, unknown> {
  const preferences: Record<string, unknown> = { ...backup.preferences, notificationsEnabled: false }
  const defaultAccount = preferences.defaultPaidFromAssetId
  if (typeof defaultAccount === 'string' && !backup.assets.assets.some((asset) => asset.id === defaultAccount)) preferences.defaultPaidFromAssetId = null
  return preferences
}

async function step(name: string, run: () => Promise<void> | void): Promise<void> {
  try {
    await run()
  } catch (error) {
    const detail = error instanceof Error && error.message ? error.message : 'unknown problem'
    throw new RestoreStepError(name, detail)
  }
}

/**
 * Replaces all data with the backup. Order: budget, assets, PLN readings, subscriptions, preferences, then reload.
 * The caller checks `canRestore()` and has the user save a safety backup first. Safe to call again after a failure.
 */
export async function applyBackup(backup: KinsenBackup, { reload = () => window.location.reload() }: { reload?: () => void } = {}): Promise<void> {
  // Everything the server or this device would reject is found here, before anything is reset.
  const upfrontProblem = restoreSizeProblem(backup) ?? serverBudgetProblem(backup.budget)
  if (upfrontProblem) throw new RestoreRefusedError(`${upfrontProblem} Nothing was changed.`)
  // Every step replaces (never merges), so running this again after a stopped restore is safe.
  // Resets the server and this device (including assets and PLN readings), then uploads the backup budget.
  await step('your budget', () => budgetRepository.replaceAccountBudget(backup.budget))
  await step('your assets', () => useAssetStore.getState().replaceAll(backup.assets))
  await step('your PLN readings', () => useElectricityStore.getState().replaceAll(backup.electricity))
  await step('your subscriptions', () => useSubscriptionStore.getState().replaceAll(backup.subscriptions))
  await step('your preferences', () => {
    useSettingsStore.getState().replacePreferences(preferencesForRestore(backup))
  })
  reload()
}
