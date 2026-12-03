import { Button } from '@astryxdesign/core/Button'
import { Selector } from '@astryxdesign/core/Selector'
import { Stack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useState } from 'react'
import { FormDialog } from '../../shared/components/FormDialog'
import { localToday } from '../../shared/format/date'
import { useBudgetStore } from '../../shared/state/budget-store'
import { buildMutations, buildReport, exportRangeOptions, resolveWindow, type ExportRange } from './export-data'

type Kind = 'mutations' | 'report'
const kindOptions: { value: Kind; label: string }[] = [
  { value: 'mutations', label: 'Mutations — every expense in the range' },
  { value: 'report', label: 'Report — budget summary' },
]

export function ExportPdfDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const snapshot = useBudgetStore((state) => state.snapshot)
  const overview = useBudgetStore((state) => state.overview)
  const [kind, setKind] = useState<Kind>('mutations')
  const [range, setRange] = useState<ExportRange>('PERIOD')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function download() {
    if (!snapshot || !overview) return
    setBusy(true)
    setError(null)
    try {
      const today = localToday()
      const window = resolveWindow(range, snapshot, today)
      const { createMutationsPdf, createReportPdf, downloadBlob } = await import('./export-pdf')
      const blob = kind === 'mutations' ? await createMutationsPdf(buildMutations(snapshot, window)) : await createReportPdf(buildReport(overview, window))
      downloadBlob(blob, `kinsen-${kind}-${today}.pdf`)
      onClose()
    } catch {
      setError('The PDF could not be created. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDialog open={open} title="Export PDF" description="Choose what to include, then download it as a PDF." mobileHeight="hug" onClose={onClose}>
      <Stack gap={4}>
        <Selector label="Document" value={kind} options={kindOptions} onChange={(value) => value && setKind(value as Kind)} />
        <Selector label="Date range" value={range} options={exportRangeOptions} onChange={(value) => value && setRange(value as ExportRange)} />
        {error && <Text type="supporting" role="alert">{error}</Text>}
        <Stack className="form-actions" direction="horizontal" justify="end" gap={2}>
          <Button label="Cancel" variant="ghost" className="button button-outline" type="button" onClick={onClose} />
          <Button label={busy ? 'Preparing…' : 'Download PDF'} variant="primary" className="button button-primary" type="button" onClick={() => void download()} isDisabled={busy || !snapshot || !overview} />
        </Stack>
      </Stack>
    </FormDialog>
  )
}
