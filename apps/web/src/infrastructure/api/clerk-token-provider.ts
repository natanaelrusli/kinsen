import { storageAccountId } from '../../shared/storage-scope'

export type ClerkTokenProvider = () => Promise<string | null>

let tokenProvider: ClerkTokenProvider | null = null

export function setClerkTokenProvider(provider: ClerkTokenProvider | null): void {
  tokenProvider = provider
}

function tokenUserId(token: string): string | null {
  try {
    const payload = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')
    const { sub } = JSON.parse(atob(payload)) as { sub?: unknown }
    return typeof sub === 'string' ? sub : null
  } catch {
    return null
  }
}

/**
 * Clerk shares its session between tabs, so another tab can switch accounts while this page still holds the previous account's data.
 * A token for anyone but the account whose data is open is withheld, so one person's budget is never uploaded to another's account.
 */
export async function getClerkToken(): Promise<string | null> {
  const token = tokenProvider ? await tokenProvider() : null
  return token !== null && tokenUserId(token) === storageAccountId() ? token : null
}
