import { create } from 'zustand'
import type { Subscription } from '@kinsen/budget-domain'
import { createDocumentSync } from '../../shared/sync/document-sync'
import { readSubscriptions, writeSubscriptions } from './subscription-storage'

function isSubscription(value: unknown): value is Subscription {
  if (value === null || typeof value !== 'object') return false
  const item = value as Partial<Subscription>
  return typeof item.id === 'string' && typeof item.name === 'string' && Array.isArray(item.segments)
}

/** Union by id; this device's copy wins for a subscription both sides hold. */
function mergeById(server: Subscription[], local: Subscription[]): Subscription[] {
  return [...new Map([...server, ...local].map((item) => [item.id, item])).values()]
}

export const subscriptionSync = createDocumentSync<Subscription[]>({
  key: 'subscriptions',
  read: readSubscriptions,
  write: writeSubscriptions,
  empty: [],
  isEmpty: (subscriptions) => subscriptions.length === 0,
  parse: (raw) => (Array.isArray(raw) ? raw.filter(isSubscription) : null),
  merge: (server, local) => mergeById(server, local),
})

type SubscriptionState = {
  subscriptions: Subscription[]
  /** Saves the whole list on this device and sends it to the server. Throws when this device cannot store it. */
  save: (subscriptions: Subscription[]) => void
  /** Restore: replaces the list here and on the server without merging. Throws if the server write fails. */
  replaceAll: (subscriptions: Subscription[]) => Promise<void>
  /** Account reset: forgets this device's list and adopts the server's emptied one. */
  reset: () => Promise<void>
}

export const useSubscriptionStore = create<SubscriptionState>((set) => ({
  subscriptions: readSubscriptions(),
  save: (subscriptions) => {
    writeSubscriptions(subscriptions)
    set({ subscriptions })
    void subscriptionSync.markDirty()
  },
  replaceAll: (subscriptions) => subscriptionSync.overwrite(subscriptions),
  reset: () => subscriptionSync.discardLocal(),
}))

// Another device's list arrives through the engine; show it as soon as it is stored.
subscriptionSync.subscribe((subscriptions) => useSubscriptionStore.setState({ subscriptions }))
