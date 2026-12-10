import { useEffect, useRef } from 'react'
import { create } from 'zustand'

type QuickAdd = { label: string; onAdd: () => void }

interface QuickAddState {
  action: QuickAdd | null
  set: (action: QuickAdd | null) => void
}

/** The page-specific action behind the mobile bar's centre button; null falls back to "New expense". */
export const useQuickAddStore = create<QuickAddState>((set) => ({ action: null, set: (action) => set({ action }) }))

/** Lets a page claim the mobile bar's add button while it is mounted. */
export function useQuickAdd(label: string, onAdd: () => void) {
  const latest = useRef(onAdd)
  latest.current = onAdd
  const set = useQuickAddStore((state) => state.set)
  useEffect(() => {
    const action = { label, onAdd: () => latest.current() }
    set(action)
    return () => { if (useQuickAddStore.getState().action === action) set(null) }
  }, [label, set])
}
