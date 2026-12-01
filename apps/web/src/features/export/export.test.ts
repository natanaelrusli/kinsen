import { calculateOverview, createSampleSnapshot, type DateOnly } from '@kinsen/budget-domain'
import { describe, expect, it } from 'vitest'
import { buildMutations, buildReport, pdfIdr, resolveWindow } from './export-data'
import { createMutationsPdf, createReportPdf } from './export-pdf'

const today = '2026-10-08' as DateOnly

describe('PDF export', () => {
  it('formats amounts as plain ASCII rupiah', () => {
    expect(pdfIdr(1250000)).toBe('Rp 1.250.000')
    expect(pdfIdr(0)).toBe('Rp 0')
  })

  it('builds newest-first mutation rows with a matching total', () => {
    const snapshot = createSampleSnapshot(today)
    const window = resolveWindow('ALL', snapshot, today)
    const data = buildMutations(snapshot, window)
    expect(data.count).toBe(snapshot.transactions.length)
    expect(data.rows.map((row) => row[0])).toEqual([...data.rows.map((row) => row[0])].sort().reverse())
    expect(data.total).toBe(snapshot.transactions.reduce((sum, item) => sum + item.amount, 0))
  })

  it('limits mutations to the chosen window', () => {
    const snapshot = createSampleSnapshot(today)
    const narrow = buildMutations(snapshot, { from: today, to: today, label: 'x' })
    expect(narrow.rows.every((row) => row[0] === today)).toBe(true)
  })

  it('builds a report with summary and category rows', () => {
    const snapshot = createSampleSnapshot(today)
    const report = buildReport(calculateOverview(snapshot, today), resolveWindow('PERIOD', snapshot, today))
    expect(report.summary.map(([label]) => label)).toContain('Safe to spend today')
    expect(report.categoryRows).toHaveLength(snapshot.categories.length)
  })

  it('renders both documents as real PDFs', async () => {
    const snapshot = createSampleSnapshot(today)
    const window = resolveWindow('ALL', snapshot, today)
    for (const blob of [
      await createMutationsPdf(buildMutations(snapshot, window)),
      await createReportPdf(buildReport(calculateOverview(snapshot, today), window)),
    ]) {
      expect(blob.type).toBe('application/pdf')
      expect(blob.size).toBeGreaterThan(1000)
    }
  })
})
