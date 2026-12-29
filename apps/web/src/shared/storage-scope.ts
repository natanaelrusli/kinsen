/**
 * Keeps each account's offline data apart when several people use one browser.
 *
 * The stores open their storage while their modules load, before Clerk knows who is signed in, so the account is remembered
 * from the last visit and fixed for the life of the page. Signing in as someone else switches it and reloads the page.
 *
 * The first account ever used in a browser keeps the original, unsuffixed names, so existing offline data needs no migration.
 */
const firstAccountKey = 'kinsen-budget-clerk-owner'
const activeAccountKey = 'kinsen-active-account'

function read(key: string): string | null {
  try { return window.localStorage.getItem(key) } catch { return null }
}

let accountId = read(activeAccountKey) ?? read(firstAccountKey)
const suffix = accountId !== null && accountId !== read(firstAccountKey) ? `:${accountId}` : ''

/** The name this page's account uses for a localStorage key or IndexedDB database. */
export function scopedStorageName(name: string): string {
  return name + suffix
}

/** The account whose data this page has open; null until someone signs in for the first time. */
export function storageAccountId(): string | null {
  return accountId
}

/** 'reload' means another account's data is open: the page must be loaded again before anything is shown. */
export function openStorageForAccount(userId: string): 'ready' | 'reload' | 'unavailable' {
  try {
    if (accountId === null && window.localStorage.getItem(firstAccountKey) === null) {
      window.localStorage.setItem(firstAccountKey, userId)
      accountId = userId
    }
    if (window.localStorage.getItem(activeAccountKey) !== userId) window.localStorage.setItem(activeAccountKey, userId)
  } catch {
    // Full storage must not lock people out of data that is already theirs; only a switch has to be remembered.
    if (accountId !== userId) return 'unavailable'
  }
  return accountId === userId ? 'ready' : 'reload'
}
