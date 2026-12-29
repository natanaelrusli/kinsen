import { create } from 'zustand'
import { sortElectricityHistory, validateElectricityHistory, type TokenObservation } from '@kinsen/budget-domain'
import { ElectricityUseCases } from '../../application/use-cases/electricity-use-cases'
import { BudgetApiClient, BudgetApiError } from '../../infrastructure/api/budget-api-client'
import { budgetRepository, electricityRepository } from '../../infrastructure/repositories/dexie-budget-repository'
import { localToday } from '../format/date'
import { scopedStorageName } from '../storage-scope'

const useCases = new ElectricityUseCases(electricityRepository)
const client = new BudgetApiClient()
const REV_KEY = scopedStorageName('kinsen-electricity-revision')
const DIRTY_KEY = scopedStorageName('kinsen-electricity-dirty')
const store = {
  get: (key: string) => { try { return localStorage.getItem(key) } catch { return null } },
  set: (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* storage unavailable */ } },
  remove: (key: string) => { try { localStorage.removeItem(key) } catch { /* storage unavailable */ } },
}
let epoch = 0
let initialization: Promise<void> | null = null
let syncing: Promise<void> | null = null

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Electricity readings could not be saved on this device.'
}

/**
 * Union by id (this device wins), then renumber same-day order so the unique date+sequence index holds.
 * shortcut: if two devices edited offline and the union is not a valid history, the server copy wins, upgrade to a per-reading merge UI if that proves common.
 */
function mergeHistories(server: TokenObservation[], local: TokenObservation[]): TokenObservation[] {
  const union = sortElectricityHistory([...new Map([...server, ...local].map((item) => [item.id, item])).values()])
  const seen = new Map<string, number>()
  const merged = union.map((item) => { const sequence = seen.get(item.date) ?? 0; seen.set(item.date, sequence + 1); return { ...item, sequence } })
  return validateElectricityHistory(merged, localToday()).errors.length ? server : merged
}

/** Two-way snapshot sync of PLN readings with the API so every device sees the same history. */
async function syncElectricity(attempt = 0): Promise<void> {
  if (syncing && attempt === 0) return syncing
  const run = (async () => {
    const captured = epoch
    try {
      const remote = await client.getElectricity()
      const local = await electricityRepository.getObservations()
      if (captured !== epoch) return
      const lastRevision = store.get(REV_KEY)
      const dirty = store.get(DIRTY_KEY) === '1' || lastRevision === null
      let next = local
      if (remote.data && remote.revision !== Number(lastRevision)) {
        const server = remote.data
        next = local.length === 0 || !dirty ? server : mergeHistories(server, local)
        if (next !== local) {
          await electricityRepository.replaceAll(next)
          if (captured !== epoch) return
          useElectricityStore.setState({ observations: next })
        }
        store.set(REV_KEY, String(remote.revision))
        if (next === server) { store.remove(DIRTY_KEY); return }
      }
      // Revision > 0 with no data means the server was reset: a clean device adopts that instead of resurrecting its old copy.
      if (remote.data === null && remote.revision > 0 && !dirty) {
        if (local.length) {
          await electricityRepository.replaceAll([])
          if (captured !== epoch) return
        }
        useElectricityStore.setState({ observations: [] })
        store.set(REV_KEY, String(remote.revision))
        return
      }
      if (!dirty && remote.data) return
      if (next.length === 0 && !remote.data) { store.set(REV_KEY, '0'); store.remove(DIRTY_KEY); return }
      try {
        const saved = await client.putElectricity(next, remote.revision)
        store.set(REV_KEY, String(saved.revision))
        store.remove(DIRTY_KEY)
      } catch (error) {
        if (error instanceof BudgetApiError && error.status === 409 && attempt < 2) { await syncElectricity(attempt + 1); return }
        throw error
      }
    } catch { /* offline or signed out: stays dirty and retries on the next sync */ }
  })()
  if (attempt === 0) { syncing = run; void run.finally(() => { if (syncing === run) syncing = null }) }
  return run
}
const markDirtyAndSync = () => { store.set(DIRTY_KEY, '1'); return syncElectricity() }
/** True when this device has PLN edits the server has not received yet. */
export const hasUnsyncedElectricityChanges = () => store.get(DIRTY_KEY) === '1'
/** True while a two-way PLN sync with the server is running. */
export const isElectricitySyncInFlight = () => syncing !== null
if (typeof window !== 'undefined') window.addEventListener('online', () => { void syncElectricity() })

type ElectricityState = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  observations: TokenObservation[]
  error: string | null
  saving: boolean
  initialize: () => Promise<void>
  refresh: () => Promise<void>
  runMutation: (operation: (useCases: ElectricityUseCases) => Promise<void>) => Promise<void>
  /** Restore: replaces local readings and overwrites the server copy (never merges). Throws if the server write fails. */
  replaceAll: (observations: TokenObservation[]) => Promise<void>
}

export const useElectricityStore = create<ElectricityState>((set, get) => ({
  status: 'idle', observations: [], error: null, saving: false,
  initialize: async () => {
    if (get().status === 'ready') return
    if (initialization) return initialization
    const captured = epoch
    set({ status: 'loading', error: null })
    let pending!: Promise<void>
    pending = (async () => {
      try {
        const observations = await useCases.getObservations()
        if (captured !== epoch) return
        set({ observations, status: 'ready', error: null })
        await syncElectricity()
      } catch (error) {
        if (captured === epoch) set({ status: 'error', error: errorMessage(error) })
      } finally {
        if (initialization === pending) initialization = null
      }
    })()
    initialization = pending
    return pending
  },
  refresh: async () => {
    const captured = epoch
    try {
      const observations = await useCases.getObservations()
      if (captured === epoch) set({ observations, status: 'ready', error: null })
    } catch (error) {
      if (captured === epoch) set({ status: 'error', error: errorMessage(error) })
      throw error
    }
  },
  runMutation: async (operation) => {
    const captured = epoch
    set({ saving: true, error: null })
    try {
      await operation(useCases)
      if (captured === epoch) await get().refresh()
      void markDirtyAndSync()
    } catch (error) {
      if (captured === epoch) set({ error: errorMessage(error) })
      throw error
    } finally {
      if (captured === epoch) set({ saving: false })
    }
  },
  replaceAll: async (observations) => {
    const problem = validateElectricityHistory(observations, localToday()).errors
    if (problem.length) throw new Error(problem.map((item) => item.message).join(' '))
    // Obsolete in-flight syncs and loads must not write over the restored data.
    epoch += 1
    syncing = null
    initialization = null
    // The server's CURRENT revision is the base, so this overwrites: a normal sync would merge by id and bring deleted readings back.
    let saved: { revision: number } | null = null
    for (let attempt = 0; saved === null; attempt += 1) {
      const remote = await client.getElectricity()
      if (observations.length === 0 && !remote.data) { saved = { revision: remote.revision }; break }
      try {
        saved = await client.putElectricity(observations, remote.revision)
      } catch (error) {
        if (!(error instanceof BudgetApiError && error.status === 409 && attempt < 2)) throw error
      }
    }
    await electricityRepository.replaceAll(observations)
    store.set(REV_KEY, String(saved.revision))
    store.remove(DIRTY_KEY)
    set({ observations, status: 'ready', error: null, saving: false })
  },
}))

budgetRepository.onAccountDataCleared(() => {
  epoch += 1
  store.remove(REV_KEY)
  store.remove(DIRTY_KEY)
  syncing = null
  initialization = null
  useElectricityStore.setState({ status: 'ready', observations: [], error: null, saving: false })
})
