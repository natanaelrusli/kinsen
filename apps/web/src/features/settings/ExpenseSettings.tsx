import { useEffect, useState } from 'react'
import { Selector } from '@astryxdesign/core/Selector'
import { Stack } from '@astryxdesign/core/Stack'
import { Heading, Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useAssetStore } from '../../shared/state/asset-store'
import { useSettingsStore } from '../../shared/state/settings-store'

/** Picks the account that new expenses are paid from unless changed in the form. */
export function DefaultAccountSettings() {
  const status = useAssetStore((state) => state.status)
  const initialize = useAssetStore((state) => state.initialize)
  const assets = useAssetStore((state) => state.data.assets)
  const accountId = useSettingsStore((state) => state.defaultPaidFromAssetId)
  const setAccountId = useSettingsStore((state) => state.setDefaultPaidFromAssetId)
  useEffect(() => { if (status === 'idle') void initialize() }, [status, initialize])
  const accounts = assets.filter((asset) => asset.balanceMode === 'LEDGER' && !asset.archivedAt)
  const options = [{ value: '', label: 'None — choose each time' }, ...accounts.map((asset) => ({ value: asset.id, label: `${asset.name} · ${asset.institution}` }))]
  const missing = accountId !== null && status === 'ready' && !accounts.some((asset) => asset.id === accountId)

  return (
    <Stack className="settings-group" gap={3}>
      <Heading level={3}>Default account</Heading>
      <Text>New expenses start with this account in “Paid from”, so the balance updates without extra taps. You can still change or clear it on any expense.</Text>
      <Selector label="Paid from" value={accountId ?? ''} options={options} onChange={(value) => setAccountId(value || null)}
        description={status === 'error' ? 'Tracked accounts could not be loaded.' : accounts.length === 0 && status === 'ready' ? 'Add a cash account in Assets to choose a default.' : missing ? 'This account is archived or removed, so new expenses start unlinked.' : undefined} />
    </Stack>
  )
}

function TargetField({ label, value, onCommit }: { label: string; value: number | null; onCommit: (amount: number | null) => void }) {
  const [draft, setDraft] = useState(value === null ? '' : String(value))
  useEffect(() => { setDraft(value === null ? '' : String(value)) }, [value])
  const commit = () => {
    const digits = draft.replace(/\D/g, '')
    onCommit(digits ? Number(digits) : null)
    if (!digits) setDraft('')
  }
  return <TextInput label={label} value={draft} onChange={(next) => setDraft(next.replace(/\D/g, ''))} onBlur={commit} onEnter={commit} isOptional placeholder="No target" description="Rupiah per day. Leave empty to only see the actual average." />
}

/** Optional daily spending targets; the Overview compares the actual averages against them. */
export function SpendingAverageSettings() {
  const weekday = useSettingsStore((state) => state.weekdayAverageTarget)
  const weekend = useSettingsStore((state) => state.weekendAverageTarget)
  const setWeekday = useSettingsStore((state) => state.setWeekdayAverageTarget)
  const setWeekend = useSettingsStore((state) => state.setWeekendAverageTarget)
  return (
    <Stack className="settings-group" gap={3}>
      <Heading level={3}>Average daily spending</Heading>
      <Text>Weekdays and weekends rarely look alike, so each gets its own average on the Overview. Set a daily target for either to see how you are tracking against it.</Text>
      <TargetField label="Weekday target (Mon–Fri)" value={weekday} onCommit={setWeekday} />
      <TargetField label="Weekend target (Sat–Sun)" value={weekend} onCommit={setWeekend} />
    </Stack>
  )
}
