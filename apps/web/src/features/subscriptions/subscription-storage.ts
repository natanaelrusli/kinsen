import type { Subscription } from '@kinsen/budget-domain'
import { scopedStorageName } from '../../shared/storage-scope'

export const subscriptionStorageKey = scopedStorageName('kinsen-subscriptions-v1')

export function readSubscriptions(): Subscription[] {
  try { return JSON.parse(localStorage.getItem(subscriptionStorageKey) ?? '[]') as Subscription[] } catch { return [] }
}

/** Throws when storage is unavailable, so callers decide how to surface it. */
export function writeSubscriptions(subscriptions: Subscription[]): void {
  localStorage.setItem(subscriptionStorageKey, JSON.stringify(subscriptions))
}
