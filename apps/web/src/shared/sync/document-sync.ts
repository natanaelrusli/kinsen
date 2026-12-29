import { BudgetApiClient, BudgetApiError, type SyncDocumentKey } from '../../infrastructure/api/budget-api-client'
import { scopedStorageName } from '../storage-scope'

export interface DocumentSyncOptions<T> {
  key: SyncDocumentKey
  /** This device's copy (also the offline cache). */
  read(): T
  /** Replaces this device's copy. Throws when storage is unavailable, so the sync is retried later. */
  write(value: T): void
  /** The value of an account that never used this feature. */
  empty: T
  isEmpty(value: T): boolean
  /** Validates an untrusted server copy; null means unusable, and nothing is changed. */
  parse(raw: unknown): T | null
  /** Combines the server copy with edits this device has not uploaded. `neverSynced` is true on a device that has not synced this document before. */
  merge(server: T, local: T, neverSynced: boolean): T
}

export interface DocumentSync<T> {
  /** Two-way sync with the server. Never throws: offline or signed-out devices stay dirty and retry. */
  sync(): Promise<void>
  /** Call after writing a local edit: records that the server has not seen it, then syncs. */
  markDirty(): Promise<void>
  /** Restore: replaces the server copy and this device's copy without merging. Throws if the server write fails. */
  overwrite(value: T): Promise<void>
  /** Account reset: drops this device's copy and picks up the server's emptied document. */
  discardLocal(): Promise<void>
  hasUnsyncedChanges(): boolean
  isSyncing(): boolean
  /** Called whenever the engine replaces this device's copy with another device's. Returns an unsubscribe function. */
  subscribe(listener: (value: T) => void): () => void
}

const storage = {
  get: (key: string) => { try { return localStorage.getItem(key) } catch { return null } },
  set: (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* storage unavailable */ } },
  remove: (key: string) => { try { localStorage.removeItem(key) } catch { /* storage unavailable */ } },
}

const registry = new Set<DocumentSync<never>>()
let active = false

/** Syncs every document now. Used on start, when the app returns to the foreground, and when the connection comes back. */
export function syncAllDocuments(): Promise<void> {
  return Promise.all([...registry].map((engine) => engine.sync())).then(() => undefined)
}

let listening = false
function listenForReasonsToSync(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  const resync = () => { if (active) void syncAllDocuments() }
  window.addEventListener('online', resync)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resync() })
}

/** Turns syncing on while a signed-in app is mounted. Returns the function that turns it off again. */
export function startDocumentSync(): () => void {
  active = true
  listenForReasonsToSync()
  void syncAllDocuments()
  return () => { active = false }
}

export function createDocumentSync<T>(options: DocumentSyncOptions<T>): DocumentSync<T> {
  const client = new BudgetApiClient()
  const revisionKey = scopedStorageName(`kinsen-sync-${options.key}-revision`)
  const dirtyKey = scopedStorageName(`kinsen-sync-${options.key}-dirty`)
  const listeners = new Set<(value: T) => void>()
  let epoch = 0
  let syncing: Promise<void> | null = null
  const same = (left: T, right: T) => JSON.stringify(left) === JSON.stringify(right)
  const adopt = (value: T) => { options.write(value); listeners.forEach((listener) => listener(value)) }

  async function sync(attempt = 0): Promise<void> {
    if (syncing && attempt === 0) return syncing
    const run = (async () => {
      const captured = epoch
      try {
        const remote = await client.getDocument(options.key)
        if (captured !== epoch) return
        const server = remote.data === null ? null : options.parse(remote.data)
        if (remote.data !== null && server === null) return
        const local = options.read()
        const lastRevision = storage.get(revisionKey)
        const neverSynced = lastRevision === null
        const dirty = storage.get(dirtyKey) === '1' || neverSynced
        let next = local
        if (server && remote.revision !== Number(lastRevision)) {
          const takeServer = options.isEmpty(local) || !dirty
          next = takeServer ? server : options.merge(server, local, neverSynced)
          if (!same(next, local)) adopt(next)
          storage.set(revisionKey, String(remote.revision))
          if (takeServer || same(next, server)) { storage.remove(dirtyKey); return }
        }
        // Revision > 0 with no data means the server was reset: a clean device adopts that instead of resurrecting its old copy.
        if (!server && remote.revision > 0 && !dirty) {
          if (remote.revision !== Number(lastRevision) || !options.isEmpty(local)) adopt(options.empty)
          storage.set(revisionKey, String(remote.revision))
          return
        }
        if (!dirty && server) return
        if (options.isEmpty(next) && !server) { storage.set(revisionKey, String(remote.revision)); storage.remove(dirtyKey); return }
        try {
          const saved = await client.putDocument(options.key, next, remote.revision)
          storage.set(revisionKey, String(saved.revision))
          storage.remove(dirtyKey)
        } catch (error) {
          if (error instanceof BudgetApiError && error.status === 409 && attempt < 2) { await sync(attempt + 1); return }
          throw error
        }
      } catch { /* offline, signed out or storage unavailable: stays dirty and retries on the next sync */ }
    })()
    if (attempt === 0) { syncing = run; void run.finally(() => { if (syncing === run) syncing = null }) }
    return run
  }

  const engine: DocumentSync<T> = {
    sync: () => sync(),
    markDirty: () => { storage.set(dirtyKey, '1'); return sync() },
    async overwrite(value) {
      // Obsolete in-flight syncs must not write over the restored copy, and a merge would bring deleted records back.
      epoch += 1
      syncing = null
      let saved: { revision: number } | null = null
      for (let attempt = 0; saved === null; attempt += 1) {
        const remote = await client.getDocument(options.key)
        try {
          saved = await client.putDocument(options.key, value, remote.revision)
        } catch (error) {
          if (!(error instanceof BudgetApiError && error.status === 409 && attempt < 2)) throw error
        }
      }
      adopt(value)
      storage.set(revisionKey, String(saved.revision))
      storage.remove(dirtyKey)
    },
    async discardLocal() {
      epoch += 1
      syncing = null
      adopt(options.empty)
      storage.remove(dirtyKey)
      storage.remove(revisionKey)
      await sync()
    },
    hasUnsyncedChanges: () => storage.get(dirtyKey) === '1',
    isSyncing: () => syncing !== null,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  registry.add(engine as DocumentSync<never>)
  return engine
}
