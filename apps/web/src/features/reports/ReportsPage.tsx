import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu'
import type { ISODateString } from '@astryxdesign/core/Calendar'
import { DateInput } from '@astryxdesign/core/DateInput'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Grid } from '@astryxdesign/core/Grid'
import { Selector } from '@astryxdesign/core/Selector'
import { Stack } from '@astryxdesign/core/Stack'
import { Switch } from '@astryxdesign/core/Switch'
import { Heading, Text } from '@astryxdesign/core/Text'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { DateOnly } from '@kinsen/budget-domain'
import { addDays } from '@kinsen/budget-domain/date-only'
import { formatDate, localToday } from '../../shared/format/date'
import { formatCompactIdr, formatIdr } from '../../shared/format/money'
import { Icon } from '../../shared/components/Icon'
import { LoadErrorState, PageHeader } from '../../shared/components/Primitives'
import { PageSkeleton } from '../../shared/components/PageSkeleton'
import { useBudgetStore } from '../../shared/state/budget-store'
import { useSettingsStore } from '../../shared/state/settings-store'
import { exportRangeOptions, resolveWindow, buildMutations, buildReport, type ExportRange } from '../export/export-data'
import { buildCategoriesCsv, buildTransactionsCsv, csvBlob } from '../export/export-csv'
import { buildReportView, customWindow } from './report-model'
import { categoryExpensesPath } from './CategoryExpensesPage'

type RangeChoice = ExportRange | 'CUSTOM'
type ExportKind = 'report-pdf' | 'mutations-pdf' | 'transactions-csv' | 'categories-csv'

const rangeOptions = [...exportRangeOptions, { value: 'CUSTOM', label: 'Custom range' }]

export function ReportsPage() {
  const status = useBudgetStore((state) => state.status)
  const initialize = useBudgetStore((state) => state.initialize)
  const snapshot = useBudgetStore((state) => state.snapshot)
  const overview = useBudgetStore((state) => state.overview)
  const separate = useSettingsStore((state) => state.reportsSeparateCommitments)
  const setSeparate = useSettingsStore((state) => state.setReportsSeparateCommitments)
  const today = localToday()
  const [range, setRange] = useState<RangeChoice>('PERIOD')
  const [from, setFrom] = useState<DateOnly>(addDays(today, -29))
  const [to, setTo] = useState<DateOnly>(today)
  const [busy, setBusy] = useState<ExportKind | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  const window = useMemo(() => {
    if (!snapshot) return null
    return range === 'CUSTOM' ? customWindow(from, to) : resolveWindow(range, snapshot, today)
  }, [range, from, to, snapshot, today])
  const view = useMemo(() => (overview && window ? buildReportView(overview, window, 10, separate ? 'separate' : 'mixed') : null), [overview, window, separate])

  if (status === 'loading') return <PageSkeleton variant="overview" label="Loading your reports" />
  if (status === 'error' || !snapshot || !overview || !window || !view) return <LoadErrorState onRetry={() => void initialize()} />

  async function run(kind: ExportKind) {
    if (!snapshot || !overview || !window || !view) return
    setBusy(kind)
    setMessage(null)
    setFailed(false)
    try {
      const { createMutationsPdf, createReportPdf, downloadBlob } = await import('../export/export-pdf')
      const filename = `kinsen-${kind}-${today}.${kind.endsWith('csv') ? 'csv' : 'pdf'}`
      const blob = kind === 'report-pdf' ? await createReportPdf(buildReport(overview, window))
        : kind === 'mutations-pdf' ? await createMutationsPdf(buildMutations(snapshot, window))
          : kind === 'transactions-csv' ? csvBlob(buildTransactionsCsv(snapshot, window))
            : csvBlob(buildCategoriesCsv(view))
      downloadBlob(blob, filename)
      setMessage(`Saved ${filename}.`)
    } catch {
      setFailed(true)
      setMessage('The file could not be created. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  const maxCategory = Math.max(1, ...view.categories.map((row) => row.spent))
  const spentCategories = view.categories.filter((row) => row.spent > 0)
  const idleCategories = view.categories.filter((row) => row.spent === 0 && row.allocation > 0)
  const delta = view.comparison
  const exportItem = (kind: ExportKind, label: string, description: string, icon: 'receipt' | 'overview') => ({
    id: kind, label, description, icon: <Icon name={icon} aria-hidden="true" size={18} />, isDisabled: busy !== null, onClick: () => void run(kind),
  })
  const exportItems: DropdownMenuOption[] = [
    { type: 'section', title: 'PDF', items: [
      exportItem('report-pdf', 'Report summary', 'Totals, categories and daily spending', 'overview'),
      exportItem('mutations-pdf', 'Transactions list', 'Every expense in this range', 'receipt'),
    ] },
    { type: 'section', title: 'Spreadsheet (CSV)', items: [
      exportItem('transactions-csv', 'Transactions', 'One row per expense', 'receipt'),
      exportItem('categories-csv', 'Categories', 'Spent and share per category', 'overview'),
    ] },
  ]

  return (
    <Stack as="div" className="reports-page" gap={0}>
      <PageHeader eyebrow="HOW IT WENT" title="Reports" description="See where your money went, compare periods, and export what you need." />

      <Stack className="reports-toolbar" direction="horizontal" gap={3}>
        <Selector label="Date range" className="activity-filter" value={range} options={rangeOptions} onChange={(value) => value && setRange(value as RangeChoice)} />
        {range === 'CUSTOM' && <>
          <DateInput label="From" value={from as ISODateString} max={to as ISODateString} onChange={(value) => value && setFrom(value as DateOnly)} presentation="native" format="system_date" />
          <DateInput label="To" value={to as ISODateString} min={from as ISODateString} max={today as ISODateString} onChange={(value) => value && setTo(value as DateOnly)} presentation="native" format="system_date" />
        </>}
        <Switch label="Commitments separate" labelPosition="start" labelSpacing="spread" className="reports-separate-switch"
          value={separate} onChange={setSeparate} />
        <DropdownMenu
          button={{ label: busy ? 'Preparing…' : 'Export', variant: 'secondary', icon: <Icon name="receipt" aria-hidden="true" size={16} />, isDisabled: busy !== null, className: 'reports-export-trigger' }}
          items={exportItems} menuWidth={280} alignment="end" presentation="adaptive" />
      </Stack>

      {message && <Text type="supporting" role={failed ? 'alert' : 'status'}>{message}</Text>}

      {view.count === 0 && view.commitmentSpent === 0 ? (
        <EmptyState className="empty-state" icon={<span className="empty-icon"><Icon name="activity" size={23} /></span>} title="No spending in this range"
          description="Pick a wider range, or record an expense to see your report." />
      ) : <>
        <Grid className="reports-tiles" columns={{ minWidth: 150, max: 4 }} gap={3}>
          <article className="stat-card"><span className="stat-label">{separate ? 'Everyday spending' : 'Spent in range'}</span><strong>{formatIdr(view.totalSpent)}</strong>
            <span className="stat-detail">{delta ? `${delta.delta > 0 ? '▲' : delta.delta < 0 ? '▼' : '•'} ${formatIdr(Math.abs(delta.delta))}${delta.deltaPct === null ? '' : ` (${(Math.abs(delta.deltaPct) * 100).toFixed(1)}%)`} vs previous ${view.days} days` : `${formatDate(window.from ?? today)} – ${formatDate(window.to ?? today)}`}</span></article>
          <article className="stat-card"><span className="stat-label">Transactions</span><strong>{view.count}</strong><span className="stat-detail">{view.days} days covered{separate && view.commitmentSpent > 0 ? ` · ${formatIdr(view.commitmentSpent)} in commitments paid separately` : ''}</span></article>
          <article className="stat-card"><span className="stat-label">Daily average</span><strong>{formatIdr(view.dailyAverage)}</strong><span className="stat-detail">{separate ? 'Everyday spending, across the whole range' : 'Across the whole range'}</span></article>
          <article className="stat-card"><span className="stat-label">Biggest category</span><strong>{view.topCategory?.name ?? '—'}</strong><span className="stat-detail">{view.topCategory ? `${formatIdr(view.topCategory.spent)} · ${Math.round(view.topCategory.share * 100)}% of spending` : 'No spending yet'}</span></article>
        </Grid>

        <section className="section-block reports-section" aria-labelledby="reports-category-title">
          <Heading level={2} id="reports-category-title">Spending by category</Heading>
          <Stack as="ul" className="reports-bars" gap={2}>
            {spentCategories.map((row) => (
              <li key={row.id} className="reports-bar-row">
                <Link className="reports-bar-name" to={categoryExpensesPath(row.id, range, from, to, separate)} aria-label={`See ${row.name} expenses`}><i style={{ background: row.color }} aria-hidden="true" />{row.name}</Link>
                <span className="reports-bar-track" aria-hidden="true">
                  <span className="reports-bar-fill" style={{ width: `${row.spent / maxCategory * 100}%`, background: row.color }} />
                </span>
                <span className="reports-bar-value">{formatIdr(row.spent)}<small>{Math.round(row.share * 100)}% of spending{row.allocation > 0 ? ` · ${Math.round(row.spent / row.allocation * 100)}% of budget` : ''}</small></span>
              </li>
            ))}
          </Stack>
          {idleCategories.length > 0 && <Text type="supporting">{idleCategories.length} {idleCategories.length === 1 ? 'category' : 'categories'} with no spending: {idleCategories.map((row) => row.name).join(', ')}.</Text>}
        </section>

        <section className="section-block reports-section" aria-labelledby="reports-daily-title">
          <Heading level={2} id="reports-daily-title">Spending over time</Heading>
          <div className="reports-chart" role="img" aria-label={`Daily spending from ${view.daily[0]?.date} to ${view.daily[view.daily.length - 1]?.date}`}>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={view.daily} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" />
                <XAxis dataKey="date" tickFormatter={(value: string) => formatDate(value as DateOnly, { day: 'numeric', month: 'short' })} minTickGap={24} stroke="var(--color-text-secondary)" fontSize={12} />
                <YAxis tickFormatter={(value: number) => formatCompactIdr(value)} width={88} stroke="var(--color-text-secondary)" fontSize={12} />
                <Tooltip formatter={(value) => formatIdr(Number(value))} labelFormatter={(label) => formatDate(String(label) as DateOnly)} />
                {separate && <Legend />}
                <Bar dataKey="amount" name={separate ? 'Everyday' : 'Spent'} stackId="spent" fill="var(--green)" radius={separate ? 0 : [3, 3, 0, 0]} />
                {separate && <Bar dataKey="commitment" name="Commitments" stackId="spent" fill="var(--color-text-yellow)" radius={[3, 3, 0, 0]} />}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <Grid className="reports-split" columns={{ minWidth: 320, max: 2 }} gap={4}>
          <section className="section-block reports-section" aria-labelledby="reports-top-title">
            <Heading level={2} id="reports-top-title">Largest expenses</Heading>
            <Stack as="ol" className="reports-top" gap={0}>
              {view.top.map((item) => (
                <li key={item.id}><span><strong>{item.description}</strong><small>{formatDate(item.date)} · {snapshot.categories.find((category) => category.id === item.categoryId)?.name ?? 'Uncategorized'}</small></span><b>{formatIdr(item.amount)}</b></li>
              ))}
            </Stack>
          </section>
          <section className="section-block reports-section" aria-labelledby="reports-commitments-title">
            <Heading level={2} id="reports-commitments-title">Commitments in range</Heading>
            <Stack as="dl" className="reports-facts" gap={0}>
              <div><dt>Paid</dt><dd>{formatIdr(view.commitments.paid)}</dd></div>
              <div><dt>Still outstanding</dt><dd>{formatIdr(view.commitments.outstanding)}</dd></div>
              <div><dt>Overdue</dt><dd className={view.commitments.overdue > 0 ? 'is-late' : undefined}>{formatIdr(view.commitments.overdue)}</dd></div>
            </Stack>
          </section>
        </Grid>
      </>}
    </Stack>
  )
}
