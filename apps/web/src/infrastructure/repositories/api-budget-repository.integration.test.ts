import 'fake-indexeddb/auto'
import { createSampleSnapshot } from '@kinsen/budget-domain'
import type { BudgetSnapshot, DateOnly, Transaction } from '@kinsen/budget-domain'
import { describe, expect, it, vi } from 'vitest'
import type { BudgetApiClient } from '../api/budget-api-client'
import { ApiBudgetRepository } from './api-budget-repository'
import { DexieBudgetRepository } from './dexie-budget-repository'

const today = '2026-10-08' as DateOnly

// Real IndexedDB-backed local store + real ApiBudgetRepository; only the HTTP client is a stateful stand-in for the server.
function setup(server: { snapshot: BudgetSnapshot }) {
  const local = new DexieBudgetRepository()
  const api = {
    getSnapshot: vi.fn(async () => ({ snapshot: server.snapshot, dataGeneration: 0 })),
    saveTransaction: vi.fn(async (transaction: Transaction) => {
      server.snapshot = { ...server.snapshot, transactions: [...server.snapshot.transactions.filter((t) => t.id !== transaction.id), transaction] }
    }),
    replaceSnapshot: vi.fn(),
  }
  return { local, api, repository: new ApiBudgetRepository(local, api as unknown as BudgetApiClient) }
}

describe('server copy reconciliation against a real local database', () => {
  it('adopts changes made on another device, then confirms before touching offline edits', async () => {
    const base = createSampleSnapshot(today)
    const server = { snapshot: base }
    const { local, api, repository } = setup(server)
    await local.clearAccountData()
    await local.replaceSnapshotFromRemote(base)

    // 1. Another device adds a transaction; with nothing unsynced here, the server copy is adopted without a prompt.
    const fromOtherDevice: Transaction = { ...base.transactions[0]!, id: 'other-device', description: 'Other device' }
    server.snapshot = { ...base, transactions: [...base.transactions, fromOtherDevice] }
    await repository.seedIfEmpty(base)
    await vi.waitFor(() => expect(repository.getSyncStatus()).toBe('SYNCED'))
    expect((await local.getSnapshot()).transactions.map((t) => t.id)).toContain('other-device')

    // 2. An offline edit is queued, and the server changes again before this device syncs.
    api.saveTransaction.mockRejectedValueOnce(new TypeError('offline'))
    const offline: Transaction = { ...base.transactions[0]!, id: 'offline-edit', description: 'Offline' }
    await repository.saveTransaction(offline)
    await vi.waitFor(() => expect(repository.getSyncStatus()).toBe('PENDING'))
    const secondFromOther: Transaction = { ...base.transactions[0]!, id: 'other-2', description: 'Other 2' }
    server.snapshot = { ...server.snapshot, transactions: [...server.snapshot.transactions, secondFromOther] }

    // 3. Coming back online: the app asks instead of sending or discarding.
    await repository.seedIfEmpty(base)
    await vi.waitFor(() => expect(repository.getSyncStatus()).toBe('NEEDS_DECISION'))
    expect(await repository.getSyncConflict()).toMatchObject({ unsentChanges: 1 })
    expect(api.saveTransaction).toHaveBeenCalledTimes(1) // only the failed offline attempt; nothing sent while asking
    expect(await local.getPendingOperations()).toHaveLength(1)

    // 4. Sending keeps both the offline edit and the other device's changes.
    await repository.resolveSyncConflict('SEND')
    await vi.waitFor(() => expect(repository.getSyncStatus()).toBe('SYNCED'))
    const ids = (await local.getSnapshot()).transactions.map((t) => t.id)
    expect(ids).toEqual(expect.arrayContaining(['other-device', 'other-2', 'offline-edit']))
    expect(server.snapshot.transactions.map((t) => t.id)).toContain('offline-edit')
    expect(await local.getPendingOperations()).toHaveLength(0)
  })

  it('discarding replaces local data with the server copy and clears the queue', async () => {
    const base = createSampleSnapshot(today)
    const server = { snapshot: base }
    const { local, api, repository } = setup(server)
    await local.clearAccountData()
    await local.replaceSnapshotFromRemote(base)
    api.saveTransaction.mockRejectedValueOnce(new TypeError('offline'))
    await repository.saveTransaction({ ...base.transactions[0]!, id: 'offline-edit', description: 'Offline' })
    server.snapshot = { ...base, transactions: [...base.transactions, { ...base.transactions[0]!, id: 'server-only', description: 'Server only' }] }

    await repository.seedIfEmpty(base)
    await vi.waitFor(() => expect(repository.getSyncStatus()).toBe('NEEDS_DECISION'))
    await repository.resolveSyncConflict('SERVER')

    expect(repository.getSyncStatus()).toBe('SYNCED')
    expect((await local.getSnapshot()).transactions.map((t) => t.id)).not.toContain('offline-edit')
    expect((await local.getSnapshot()).transactions.map((t) => t.id)).toContain('server-only')
    expect(await local.getPendingOperations()).toHaveLength(0)
    expect(server.snapshot.transactions.map((t) => t.id)).not.toContain('offline-edit')
  })
})
