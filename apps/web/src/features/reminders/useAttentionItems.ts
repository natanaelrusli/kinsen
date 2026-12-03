import { useEffect, useMemo, useState } from 'react'
import { collectAttention, type AttentionItem } from '@kinsen/budget-domain'
import { useBudgetStore } from '../../shared/state/budget-store'
import { useElectricityStore } from '../../shared/state/electricity-store'
import { useSettingsStore } from '../../shared/state/settings-store'

const eveningHour = 19

/** Things that need attention today, from the loaded budget. Re-evaluates when the app is reopened. */
export function useAttentionItems(): AttentionItem[] {
  const overview = useBudgetStore((state) => state.overview)
  const leadDays = useSettingsStore((state) => state.reminderLeadDays)
  const eveningNudge = useSettingsStore((state) => state.eveningNudge)
  const noSpendDays = useSettingsStore((state) => state.noSpendDays)
  const electricityStatus = useElectricityStore((state) => state.status)
  const observations = useElectricityStore((state) => state.observations)
  const initializeElectricity = useElectricityStore((state) => state.initialize)
  const [visibleTick, setVisibleTick] = useState(0)

  useEffect(() => { if (electricityStatus === 'idle') void initializeElectricity() }, [electricityStatus, initializeElectricity])
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') setVisibleTick((tick) => tick + 1) }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  // Staying open across 19:00 should still surface the evening nudge.
  useEffect(() => {
    if (!eveningNudge) return
    const now = new Date()
    const target = new Date(now)
    target.setHours(eveningHour, 0, 0, 0)
    if (now >= target) return
    const timer = setTimeout(() => setVisibleTick((tick) => tick + 1), target.getTime() - now.getTime())
    return () => clearTimeout(timer)
  }, [eveningNudge])

  return useMemo(() => {
    if (!overview) return []
    return collectAttention(overview, {
      leadDays,
      electricityObservations: observations,
      remindLogSpending: eveningNudge && new Date().getHours() >= eveningHour,
      noSpendDays,
    })
    // visibleTick re-runs the check (including the time of day) when the app returns to the foreground.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview, leadDays, observations, eveningNudge, noSpendDays, visibleTick])
}
