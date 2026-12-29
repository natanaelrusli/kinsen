import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Loads the module the way a page load does: the account is read once, at import. */
async function loadPage() {
  vi.resetModules()
  const scope = await import('./storage-scope')
  const tokens = await import('../infrastructure/api/clerk-token-provider')
  return { ...scope, ...tokens }
}

const tokenFor = (sub: string) => `header.${btoa(JSON.stringify({ sub })).replace(/=+$/, '')}.signature`

describe('storage per account', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear() })

  it('keeps the original names for the first account, including one from before this feature', async () => {
    const fresh = await loadPage()
    expect(fresh.storageAccountId()).toBeNull()
    expect(fresh.openStorageForAccount('user_a')).toBe('ready')
    expect(fresh.storageAccountId()).toBe('user_a')
    expect(fresh.scopedStorageName('kinsen-budget')).toBe('kinsen-budget')

    window.localStorage.clear()
    window.localStorage.setItem('kinsen-budget-clerk-owner', 'user_a')
    const existing = await loadPage()
    expect(existing.openStorageForAccount('user_a')).toBe('ready')
    expect(existing.scopedStorageName('kinsen-budget')).toBe('kinsen-budget')
  })

  it('gives a second account separate names after one reload, and the first account its own data back', async () => {
    expect((await loadPage()).openStorageForAccount('user_a')).toBe('ready')
    expect((await loadPage()).openStorageForAccount('user_b')).toBe('reload')
    const second = await loadPage()
    expect(second.scopedStorageName('kinsen-budget')).toBe('kinsen-budget:user_b')
    expect(second.openStorageForAccount('user_b')).toBe('ready')
    expect((await loadPage()).openStorageForAccount('user_a')).toBe('reload')
    const back = await loadPage()
    expect(back.scopedStorageName('kinsen-budget')).toBe('kinsen-budget')
    expect(back.openStorageForAccount('user_a')).toBe('ready')
  })

  it('does not hand the unnamed storage to two accounts when two tabs sign in for the first time', async () => {
    const tab = await loadPage()
    window.localStorage.setItem('kinsen-budget-clerk-owner', 'user_a')
    expect(tab.openStorageForAccount('user_b')).toBe('reload')
  })

  it('reports blocked storage', async () => {
    const page = await loadPage()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(page.openStorageForAccount('user_a')).toBe('unavailable')
  })

  it('still opens data that is already yours when storage is full, but not a switch it cannot remember', async () => {
    window.localStorage.setItem('kinsen-budget-clerk-owner', 'user_a')
    const page = await loadPage()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    expect(page.openStorageForAccount('user_a')).toBe('ready')
    expect(page.openStorageForAccount('user_b')).toBe('unavailable')
  })

  it('withholds the token of an account whose data is not open on this page', async () => {
    const page = await loadPage()
    page.setClerkTokenProvider(async () => tokenFor('user_a'))
    expect(await page.getClerkToken()).toBeNull()
    page.openStorageForAccount('user_a')
    expect(await page.getClerkToken()).toBe(tokenFor('user_a'))
    page.setClerkTokenProvider(async () => tokenFor('user_b'))
    expect(await page.getClerkToken()).toBeNull()
    page.setClerkTokenProvider(async () => 'not-a-token')
    expect(await page.getClerkToken()).toBeNull()
  })

  it('opens a separate budget database for each account', async () => {
    const { createSampleSnapshot } = await import('@kinsen/budget-domain')
    ;(await loadPage()).openStorageForAccount('user_a')
    const first = await import('../infrastructure/repositories/dexie-budget-repository')
    await first.budgetRepository.adoptRemoteSnapshot(createSampleSnapshot('2024-01-02'))
    ;(await loadPage()).openStorageForAccount('user_b')
    await loadPage()
    const second = await import('../infrastructure/repositories/dexie-budget-repository')
    expect((await second.budgetRepository.getSnapshot()).period).toBeNull()
    expect((await first.budgetRepository.getSnapshot()).period).not.toBeNull()
  })
})
