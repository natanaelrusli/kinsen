/**
 * The address to show after switching accounts. Pages keep their address, but one that names the previous account's record
 * goes to its list, and query strings are dropped because they can hold a search or filter. Settings only names a section there.
 */
export function addressForNextAccount(pathname: string, search: string): string {
  if (/^\/assets\/./.test(pathname)) return '/assets'
  if (/^\/reports\/category\/./.test(pathname)) return '/reports'
  return pathname === '/settings' ? pathname + search : pathname
}

/** Loads the app again for another account, on the same page where possible. */
export function restartApp(): void {
  window.history.replaceState(null, '', addressForNextAccount(window.location.pathname, window.location.search))
  window.location.reload()
}
