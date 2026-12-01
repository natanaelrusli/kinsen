import { Button } from '@astryxdesign/core/Button'
import { Selector } from '@astryxdesign/core/Selector'
import { Stack } from '@astryxdesign/core/Stack'
import { Heading, Text } from '@astryxdesign/core/Text'
import { useState } from 'react'
import { Icon } from '../../shared/components/Icon'
import { localToday } from '../../shared/format/date'
import { useBudgetStore } from '../../shared/state/budget-store'
import { buildMutations, buildReport, exportRangeOptions, resolveWindow, type ExportRange } from './export-data'

type Kind = 'mutations' | 'report'

export function ExportSettings() {
  const snapshot = useBudgetStore((state) => state.snapshot)
  const overview = useBudgetStore((state) => state.overview)
  const [range, setRange] = useState<ExportRange>('PERIOD')
  const [busy, setBusy] = useState<Kind | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const ready = Boolean(snapshot && overview)

  async function run(kind: Kind) {
    if (!snapshot || !overview) return
    setBusy(kind)
    setMessage(null)
    setFailed(false)
    try {
      const today = localToday()
      const window = resolveWindow(range, snapshot, today)
      const { createMutationsPdf, createReportPdf, downloadBlob } = await import('./export-pdf')
      const blob = kind === 'mutations' ? await createMutationsPdf(buildMutations(snapshot, window)) : await createReportPdf(buildReport(overview, window))
      const filename = `kinsen-${kind}-${today}.pdf`
      downloadBlob(blob, filename)
      setMessage(`Saved ${filename}.`)
    } catch {
      setFailed(true)
      setMessage('The PDF could not be created. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Stack gap={6}>
      <Stack className="settings-group" gap={3}>
        <Heading level={3}>Range</Heading>
        <Text>Choose which transactions the PDF covers. The budget period option needs a budget to be set up.</Text>
        <Selector label="Date range" className="activity-filter" value={range} options={exportRangeOptions} onChange={(value) => value && setRange(value as ExportRange)} />
      </Stack>
      <Stack className="settings-group" gap={3}>
        <Heading level={3}>Mutations PDF</Heading>
        <Text>A statement-style list of every expense in the range: date, time, description, category and amount, with a total.</Text>
        <Button label={busy === 'mutations' ? 'Preparing…' : 'Download mutations PDF'} variant="secondary" isDisabled={!ready || busy !== null}
          icon={<Icon name="receipt" aria-hidden="true" size={17} />} onClick={() => void run('mutations')} />
      </Stack>
      <Stack className="settings-group" gap={3}>
        <Heading level={3}>Report PDF</Heading>
        <Text>A summary of your budget: totals, safe to spend, category allocations versus spending, upcoming commitments and your largest expenses.</Text>
        <Button label={busy === 'report' ? 'Preparing…' : 'Download report PDF'} variant="secondary" isDisabled={!ready || busy !== null}
          icon={<Icon name="overview" aria-hidden="true" size={17} />} onClick={() => void run('report')} />
      </Stack>
      <Stack className="settings-group" gap={3}>
        <Heading level={3}>Full reports</Heading>
        <Text>See charts, compare periods, and export CSV files on the Reports page.</Text>
        <Button label="Open Reports" variant="secondary" href="/reports" icon={<Icon name="activity" aria-hidden="true" size={17} />} />
      </Stack>
      {message && <Text type="supporting" role={failed ? 'alert' : 'status'}>{message}</Text>}
    </Stack>
  )
}
