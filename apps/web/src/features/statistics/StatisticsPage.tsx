import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Grid } from '@astryxdesign/core/Grid'
import { Selector } from '@astryxdesign/core/Selector'
import { Stack } from '@astryxdesign/core/Stack'
import { Table, proportional } from '@astryxdesign/core/Table'
import type { TableColumn } from '@astryxdesign/core/Table'
import { Heading, Text } from '@astryxdesign/core/Text'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { DateOnly } from '@kinsen/budget-domain'
import { formatDate, formatMonth, localToday } from '../../shared/format/date'
import { formatCompactIdr, formatIdr } from '../../shared/format/money'
import { Icon } from '../../shared/components/Icon'
import { LoadErrorState, PageHeader } from '../../shared/components/Primitives'
import { PageSkeleton } from '../../shared/components/PageSkeleton'
import { useBudgetStore } from '../../shared/state/budget-store'
import { buildStatisticsView, type CategoryTrend } from './statistics-model'

const monthOptions = [3, 6, 12].map((count) => ({ value: String(count), label: `Last ${count} months` }))
const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Direction is written out, so it never depends on an arrow or a color alone. */
function versusUsual(spent: number, usual: number): string {
  if (spent === usual) return 'Same as usual'
  return `${formatIdr(Math.abs(spent - usual))} ${spent > usual ? 'more' : 'less'} than usual`
}

export function StatisticsPage() {
  const status = useBudgetStore((state) => state.status)
  const initialize = useBudgetStore((state) => state.initialize)
  const snapshot = useBudgetStore((state) => state.snapshot)
  const today = localToday()
  const [monthCount, setMonthCount] = useState('6')
  const view = useMemo(() => (snapshot ? buildStatisticsView(snapshot, today, Number(monthCount)) : null), [snapshot, today, monthCount])

  if (status === 'loading') return <PageSkeleton variant="overview" label="Loading your statistics" />
  if (status === 'error' || !snapshot) return <LoadErrorState onRetry={() => void initialize()} />

  const hasHistory = view !== null && view.completedMonths > 0
  const maxWeekday = Math.max(1, ...(view?.weekdays.map((row) => row.average) ?? []))
  const categoryColumns: TableColumn<CategoryTrend>[] = [
    { key: 'name', header: 'Category', width: proportional(1, { minWidth: 90 }), renderCell: (row) => <span className="reports-bar-name" style={{ whiteSpace: 'normal' }}><i style={{ background: row.color }} aria-hidden="true" />{row.name}</span> },
    { key: 'thisMonth', header: 'This month', width: proportional(1, { minWidth: 90 }), renderCell: (row) => <Stack gap={0.5}><Text>{formatIdr(row.thisMonth)}</Text>{hasHistory && <Text type="supporting">{versusUsual(row.thisMonth, row.usualByNow)}</Text>}</Stack> },
    ...(hasHistory ? [{ key: 'monthlyAverage', header: 'Average', width: proportional(1, { minWidth: 90 }), renderCell: (row: CategoryTrend) => formatIdr(row.monthlyAverage) }] : []),
  ]

  return (
    <Stack as="div" className="reports-page" gap={0}>
      <PageHeader eyebrow="YOUR HABITS" title="Statistics" description="See how your spending changes from month to month, and what drives it." />

      <Stack className="reports-toolbar" direction="horizontal" gap={3}>
        <Selector label="Time span" className="activity-filter" value={monthCount} options={monthOptions} onChange={(value) => value && setMonthCount(value)} />
      </Stack>

      {!view ? (
        <EmptyState className="empty-state" icon={<span className="empty-icon"><Icon name="activity" size={23} /></span>} title="No spending in these months"
          description="Pick a longer time span, or record an expense to see your statistics." />
      ) : <>
        <Grid className="reports-tiles" columns={{ minWidth: 150, max: 4 }} gap={3}>
          <article className="stat-card"><span className="stat-label">This month so far</span><strong>{formatIdr(view.thisMonth)}</strong>
            <span className="stat-detail">{hasHistory ? `${versusUsual(view.thisMonth, view.usualByNow)} by this day` : 'Comparisons need one full past month'}</span></article>
          <article className="stat-card"><span className="stat-label">Average month</span><strong>{hasHistory ? formatIdr(view.monthlyAverage) : '—'}</strong>
            <span className="stat-detail">{hasHistory ? `Across ${view.completedMonths} full ${view.completedMonths === 1 ? 'month' : 'months'}` : 'Needs one full past month'}</span></article>
          <article className="stat-card"><span className="stat-label">Typical expense</span><strong>{view.typicalExpense > 0 ? formatIdr(view.typicalExpense) : '—'}</strong>
            <span className="stat-detail">Half cost less, half cost more, without commitments</span></article>
          <article className="stat-card"><span className="stat-label">No-spend days</span><strong>{view.noSpendDays}</strong>
            <span className="stat-detail">Of {view.days} {view.days === 1 ? 'day' : 'days'} since {formatDate(view.from)}</span></article>
        </Grid>

        <section className="section-block reports-section" aria-labelledby="statistics-months-title">
          <Heading level={2} id="statistics-months-title">Spending by month</Heading>
          <div className="reports-chart" role="img" aria-label={`Monthly spending from ${formatMonth(view.from)} to ${formatMonth(today)}. The values are in the table below.`}>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={view.months} maxBarSize={48} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" />
                <XAxis dataKey="month" tickFormatter={(value: string) => formatDate(value as DateOnly, { month: 'short' })} tickLine={false} stroke="var(--color-text-secondary)" fontSize={12} />
                <YAxis tickFormatter={(value: number) => formatCompactIdr(value)} width={88} tickLine={false} axisLine={false} stroke="var(--color-text-secondary)" fontSize={12} />
                <Tooltip formatter={(value) => formatIdr(Number(value))} labelFormatter={(label) => formatMonth(String(label) as DateOnly)} cursor={{ fill: 'var(--color-border)', opacity: 0.4 }} />
                <Legend />
                <Bar dataKey="everyday" name="Everyday" stackId="spent" fill="var(--green)" stroke="var(--surface)" />
                <Bar dataKey="commitment" name="Commitments" stackId="spent" fill="var(--color-text-yellow)" stroke="var(--surface)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <details className="asset-chart-data">
            <summary>View monthly values</summary>
            <table>
              <caption className="sr-only">Spending by month</caption>
              <thead><tr><th scope="col">Month</th><th scope="col">Everyday</th><th scope="col">Commitments</th><th scope="col">Total</th></tr></thead>
              <tbody>
                {view.months.map((row) => <tr key={row.month}><th scope="row">{formatMonth(row.month)}</th><td>{formatIdr(row.everyday)}</td><td>{formatIdr(row.commitment)}</td><td>{formatIdr(row.total)}</td></tr>)}
              </tbody>
            </table>
          </details>
        </section>

        <section className="section-block reports-section" aria-labelledby="statistics-categories-title">
          <Heading level={2} id="statistics-categories-title">Categories this month</Heading>
          {hasHistory && <Text type="supporting">“Usual” is what you had spent by this day of the month, averaged over full past months.</Text>}
          <Table<CategoryTrend> data={view.categories} columns={categoryColumns} idKey="id" rowCount={view.categories.length} density="compact" dividers="rows" textOverflow="wrap" />
        </section>

        <Grid className="reports-split" columns={{ minWidth: 320, max: 2 }} gap={4}>
          <section className="section-block reports-section" aria-labelledby="statistics-weekdays-title">
            <Heading level={2} id="statistics-weekdays-title">Average by day of the week</Heading>
            <Text type="supporting">Without commitments. Days with no spending count as zero.</Text>
            <Stack as="ul" className="reports-bars statistics-weekdays" gap={1}>
              {view.weekdays.map((row) => (
                <li key={row.weekday} className="reports-bar-row">
                  <span>{weekdayNames[row.weekday]}</span>
                  <span className="reports-bar-track" aria-hidden="true">{row.average > 0 && <span className="reports-bar-fill" style={{ width: `${row.average / maxWeekday * 100}%`, background: 'var(--green)' }} />}</span>
                  <span className="reports-bar-value">{formatIdr(row.average)}</span>
                </li>
              ))}
            </Stack>
          </section>
          <section className="section-block reports-section" aria-labelledby="statistics-frequent-title">
            <Heading level={2} id="statistics-frequent-title">Most frequent expenses</Heading>
            {view.frequent.length === 0 ? <Text type="supporting">Expenses you record more than once with the same description appear here.</Text> : (
              <Stack as="ol" className="reports-top" gap={0}>
                {view.frequent.map((row) => <li key={row.description}><span><strong>{row.description}</strong><small>{row.count} times · {formatIdr(Math.round(row.total / row.count))} on average</small></span><b>{formatIdr(row.total)}</b></li>)}
              </Stack>
            )}
          </section>
        </Grid>
      </>}
    </Stack>
  )
}
