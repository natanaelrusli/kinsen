import { Button } from '@astryxdesign/core/Button'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Stack } from '@astryxdesign/core/Stack'
import { Table, proportional } from '@astryxdesign/core/Table'
import type { TableColumn } from '@astryxdesign/core/Table'
import { Text } from '@astryxdesign/core/Text'
import { useMemo } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import type { DateOnly } from '@kinsen/budget-domain'
import { formatDate, localToday } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'
import { Icon } from '../../shared/components/Icon'
import { LoadErrorState, PageHeader } from '../../shared/components/Primitives'
import { PageSkeleton } from '../../shared/components/PageSkeleton'
import { useBudgetStore } from '../../shared/state/budget-store'
import { resolveWindow, transactionsInWindow, type ExportRange } from '../export/export-data'
import { customWindow } from './report-model'

type Row = { id: string; date: DateOnly; description: string; amount: number; commitment: boolean }
const RANGES: readonly string[] = ['PERIOD', 'LAST_30', 'ALL']
const isDate = (value: string | null): value is DateOnly => value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value)

/** Builds the link a report category opens, carrying the report's date range and commitments setting. */
export function categoryExpensesPath(categoryId: string, range: string, from: DateOnly, to: DateOnly, separate: boolean): string {
  const params = new URLSearchParams({ range })
  if (range === 'CUSTOM') { params.set('from', from); params.set('to', to) }
  if (separate) params.set('separate', '1')
  return `/reports/category/${encodeURIComponent(categoryId)}?${params.toString()}`
}

export function CategoryExpensesPage() {
  const { categoryId = '' } = useParams()
  const [search] = useSearchParams()
  const status = useBudgetStore((state) => state.status)
  const initialize = useBudgetStore((state) => state.initialize)
  const snapshot = useBudgetStore((state) => state.snapshot)
  const today = localToday()

  const range = search.get('range') ?? 'PERIOD'
  const from = search.get('from')
  const to = search.get('to')
  const separate = search.get('separate') === '1'

  const data = useMemo(() => {
    if (!snapshot) return null
    const window = range === 'CUSTOM' && isDate(from) && isDate(to) ? customWindow(from, to)
      : resolveWindow((RANGES.includes(range) ? range : 'PERIOD') as ExportRange, snapshot, today)
    const known = new Set(snapshot.categories.map((category) => category.id))
    const category = snapshot.categories.find((item) => item.id === categoryId)
    const items = transactionsInWindow(snapshot, window)
      .filter((item) => (categoryId === 'uncategorized' ? !known.has(item.categoryId) : item.categoryId === categoryId) && !(separate && item.plannedExpenseId))
    return { window, category, items, total: items.reduce((sum, item) => sum + item.amount, 0) }
  }, [snapshot, categoryId, range, from, to, separate, today])

  if (status === 'loading') return <PageSkeleton variant="overview" label="Loading expenses" />
  if (status === 'error' || !snapshot || !data) return <LoadErrorState onRetry={() => void initialize()} />
  if (!data.category && categoryId !== 'uncategorized') return <EmptyState className="empty-state" icon={<span className="empty-icon"><Icon name="warning" size={23} /></span>} title="Category not found" description="It may have been removed." actions={<Button label="Back to reports" variant="secondary" href="/reports" />} />

  const name = data.category?.name ?? 'Uncategorized'
  const rows: Row[] = data.items.map((item) => ({ id: item.id, date: item.date, description: item.description, amount: item.amount, commitment: Boolean(item.plannedExpenseId) }))
  const columns: TableColumn<Row>[] = [
    { key: 'date', header: 'Date', width: proportional(1), renderCell: (item) => formatDate(item.date) },
    { key: 'description', header: 'Description', width: proportional(3), renderCell: (item) => <Stack gap={0.5}><Text>{item.description}</Text>{item.commitment && <Text type="supporting">Commitment</Text>}</Stack> },
    { key: 'amount', header: 'Amount', width: proportional(1), renderCell: (item) => formatIdr(item.amount) },
  ]

  return (
    <Stack as="div" className="reports-page" gap={0}>
      <PageHeader eyebrow="REPORTS" title={name} description={`${data.items.length} ${data.items.length === 1 ? 'expense' : 'expenses'} · ${formatIdr(data.total)} · ${data.window.from ? `${formatDate(data.window.from)} – ${formatDate(data.window.to ?? today)}` : 'All time'}`}
        actions={<Button label="Back to reports" variant="secondary" href="/reports" icon={<Icon name="arrow" size={15} />} />} />
      {data.items.length === 0
        ? <EmptyState className="empty-state" icon={<span className="empty-icon"><Icon name="activity" size={23} /></span>} title="No expenses here" description="Nothing was spent in this category for the selected range." />
        : <Table<Row> data={rows} columns={columns} idKey="id" rowCount={data.items.length} density="compact" dividers="rows" hasHover textOverflow="wrap" />}
    </Stack>
  )
}
