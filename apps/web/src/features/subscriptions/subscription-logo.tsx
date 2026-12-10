import { useEffect, useState } from 'react'
import { BudgetApiClient, BudgetApiError } from '../../infrastructure/api/budget-api-client'

const client = new BudgetApiClient()

/** Names already looked up this session (hit or miss), so the same service is never fetched twice. */
const lookups = new Map<string, Promise<string | null>>()

export function lookupSubscriptionLogo(name: string): Promise<string | null> {
  const key = name.trim().toLowerCase()
  if (key.length < 2) return Promise.resolve(null)
  let pending = lookups.get(key)
  if (!pending) {
    const request = client.findSubscriptionLogo(name.trim()).then((logo) => logo.dataUrl)
    pending = request.catch((error: unknown) => {
      // A 404 is a definite answer and stays cached; offline or server trouble is retried next time.
      if (!(error instanceof BudgetApiError && error.status === 404)) lookups.delete(key)
      return null
    })
    lookups.set(key, pending)
  }
  return pending
}

/** Looks the name up once it stops changing; `null` while searching or when nothing was found. */
export function useSubscriptionLogoLookup(name: string, enabled: boolean): { logo: string | null; searching: boolean } {
  const [state, setState] = useState<{ name: string; logo: string | null } | null>(null)
  const trimmed = name.trim()
  useEffect(() => {
    if (!enabled || trimmed.length < 2) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      void lookupSubscriptionLogo(trimmed).then((logo) => { if (!cancelled) setState({ name: trimmed, logo }) })
    }, 600)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [trimmed, enabled])
  const settled = state?.name === trimmed
  return { logo: enabled && settled ? state.logo : null, searching: enabled && trimmed.length >= 2 && !settled }
}

/** Service icon, falling back to the first letter of the name. */
export function SubscriptionLogo({ name, logoUrl, className = '' }: { name: string; logoUrl?: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [logoUrl])
  const showImage = Boolean(logoUrl) && !failed
  return (
    <span className={`transaction-icon subscription-monogram${showImage ? ' has-logo' : ''} ${className}`.trim()} aria-hidden="true">
      {showImage ? <img src={logoUrl} alt="" className="subscription-logo-image" onError={() => setFailed(true)} /> : name.trim().charAt(0).toUpperCase()}
    </span>
  )
}
