import { compareTransactionsNewestFirst, formatDate, localToday } from '../../shared/format/date'
import { Selector } from '@astryxdesign/core/Selector'
import { addDays } from '@kinsen/budget-domain/date-only'
import { Button } from '@astryxdesign/core/Button'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import type { Transaction } from '@kinsen/budget-domain'
import { formatIdr } from '../../shared/format/money'
import { Icon } from '../../shared/components/Icon'
import { LoadErrorState, PageHeader } from '../../shared/components/Primitives'
import { PageSkeleton } from '../../shared/components/PageSkeleton'
import { ConfirmationDialog } from '../../shared/components/ConfirmationDialog'
import { useBudgetStore } from '../../shared/state/budget-store'
import { ExportPdfDialog } from '../export/ExportPdfDialog'
import { TransactionForm } from './TransactionForm'
import { TransactionRow } from './TransactionRow'
import { useUndoableTransactionDelete } from './useUndoableTransactionDelete'
import { RECORD_PAGE_SIZE, RecordPagination } from '../../shared/components/RecordPagination'

// Activity-only positions are keyed to router entries so Back/Forward can restore without shell-wide scroll state.

type ActivityRange = 'ALL' | 'PERIOD' | 'WEEK' | 'MONTH'
const ALL_CATEGORIES = 'ALL'
const rangeOptions: { value: ActivityRange; label: string }[] = [
  { value: 'ALL', label: 'All time' },
  { value: 'PERIOD', label: 'This budget period' },
  { value: 'WEEK', label: 'Last 7 days' },
  { value: 'MONTH', label: 'Last 30 days' },
]

function dayLabel(date: string, today: string): string {
  if (date === today) return 'Today'
  if (date === addDays(today, -1)) return 'Yesterday'
  return formatDate(date, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
}

const activityScrollPositions = new Map<string, number>()

export function TransactionsPage() {
  const status = useBudgetStore((state) => state.status)
  const initialize = useBudgetStore((state) => state.initialize)
  const snapshot = useBudgetStore((state) => state.snapshot)
  const overview = useBudgetStore((state) => state.overview)
  const runMutation = useBudgetStore((state) => state.runMutation)
  const [formOpen, setFormOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [page, setPage] = useState(1)
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') ?? ''
  const categoryFilter = searchParams.get('category') ?? ALL_CATEGORIES
  const rangeParam = searchParams.get('range')
  const range: ActivityRange = rangeOptions.some((option) => option.value === rangeParam) ? rangeParam as ActivityRange : 'ALL'
  const setFilter = (key: string, value: string | null) => {
    const nextParams = new URLSearchParams(searchParams)
    if (value) nextParams.set(key, value)
    else nextParams.delete(key)
    setSearchParams(nextParams, { replace: true })
  }
  const location = useLocation()
  const navigationType = useNavigationType()
  const previousLocation = useRef(location)
  const initializedScroll = useRef(false)
  const [confirmingTransaction, setConfirmingTransaction] = useState<Transaction | null>(null)
  useEffect(() => setPage(1), [query, categoryFilter, range])
  useLayoutEffect(() => {
    const previous = previousLocation.current
    const main = document.querySelector<HTMLElement>('.app-frame [role="main"]')
    if (!initializedScroll.current) {
      const restore = navigationType === 'POP' ? activityScrollPositions.get(location.key) : undefined
      const scrollTop = restore ?? 0
      if (main) main.scrollTop = scrollTop
      activityScrollPositions.set(location.key, scrollTop)
      initializedScroll.current = true
    } else if (previous.pathname === location.pathname && previous.key !== location.key) {
      if (navigationType === 'POP') {
        const scrollTop = activityScrollPositions.get(location.key) ?? 0
        if (main) main.scrollTop = scrollTop
      } else if (navigationType === 'REPLACE') {
        const scrollTop = main?.scrollTop ?? activityScrollPositions.get(previous.key) ?? 0
        activityScrollPositions.delete(previous.key)
        activityScrollPositions.set(location.key, scrollTop)
      } else {
        if (main) main.scrollTop = 0
        activityScrollPositions.set(location.key, 0)
      }
    }
    previousLocation.current = location
  }, [location, navigationType])

  useLayoutEffect(() => {
    const main = document.querySelector<HTMLElement>('.app-frame [role="main"]')
    if (!main) return
    const saveScrollPosition = () => activityScrollPositions.set(location.key, main.scrollTop)
    main.addEventListener('scroll', saveScrollPosition, { passive: true })
    return () => {
      saveScrollPosition()
      main.removeEventListener('scroll', saveScrollPosition)
    }
  }, [location.key])
  const { error, message: deleteMessage, undoTransaction, deleting, deleteTransaction, undoDelete } = useUndoableTransactionDelete(runMutation)

  const transactions = useMemo(() => (snapshot?.transactions ?? []).slice().sort(compareTransactionsNewestFirst), [snapshot?.transactions])
  const categoryNames = useMemo(() => new Map((snapshot?.categories ?? []).map((category) => [category.id, category.name])), [snapshot?.categories])
  const searchableTransactions = useMemo(() => transactions.map((transaction) => ({
    transaction,
    text: `${transaction.description} ${categoryNames.get(transaction.categoryId) ?? ''}`.toLowerCase(),
  })), [transactions, categoryNames])
  const normalizedQuery = query.trim().toLowerCase()
  const today = localToday()
  const period = snapshot?.period
  const matchingTransactions = useMemo(() => {
    const from = range === 'WEEK' ? addDays(today, -6) : range === 'MONTH' ? addDays(today, -29) : range === 'PERIOD' ? period?.startDate : undefined
    const to = range === 'PERIOD' ? period?.endDate : undefined
    return searchableTransactions
      .filter(({ text, transaction }) => text.includes(normalizedQuery)
        && (categoryFilter === ALL_CATEGORIES || transaction.categoryId === categoryFilter)
        && (!from || transaction.date >= from)
        && (!to || transaction.date <= to))
      .map(({ transaction }) => transaction)
  }, [searchableTransactions, normalizedQuery, categoryFilter, range, today, period?.startDate, period?.endDate])
  const filtersActive = categoryFilter !== ALL_CATEGORIES || range !== 'ALL' || normalizedQuery !== ''
  const pageCount = Math.max(1, Math.ceil(matchingTransactions.length / RECORD_PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const visibleTransactions = matchingTransactions.slice((currentPage - 1) * RECORD_PAGE_SIZE, currentPage * RECORD_PAGE_SIZE)
  const dayGroups = useMemo(() => {
    const groups: { date: string; items: Transaction[]; total: number }[] = []
    for (const transaction of visibleTransactions) {
      const last = groups[groups.length - 1]
      if (last && last.date === transaction.date) { last.items.push(transaction); last.total += transaction.amount }
      else groups.push({ date: transaction.date, items: [transaction], total: transaction.amount })
    }
    return groups
  }, [visibleTransactions])
  if (status === 'loading') return <PageSkeleton variant="list" label="Loading your activity" />
  if (status === 'error' || !snapshot || !overview) return <LoadErrorState onRetry={() => void initialize()} />


  return (
    <>
      <PageHeader eyebrow="WHAT YOU SPENT" title="Activity" description="Every recorded expense, with the actuals that shape today's number." actions={<><Button label="Export PDF" variant="secondary" type="button" onClick={() => setExportOpen(true)} icon={<Icon name="receipt" size={17} />} /><Button label="New expense" className="button button-primary" variant="primary" type="button" onClick={() => { setEditing(null); setFormOpen(true) }} icon={<Icon name="plus" size={18} />}></Button></>} />
      <div className="activity-summary-row"><div><span className="stat-label">Spent this period</span><strong>{formatIdr(overview.actualSpent)}</strong></div><div className="activity-summary-caption"><Icon name="receipt" size={18} /><span>{transactions.length} recorded {transactions.length === 1 ? 'expense' : 'expenses'}</span></div></div>
      <section className="section-block activity-section">
        <div className="section-heading"><div><p className="eyebrow">TRANSACTION HISTORY</p><h2>Recent activity</h2></div><TextInput label="Search activity" isLabelHidden className="search-field" startIcon={<Icon name="search" size={17} />} placeholder="Search activity" value={query} onChange={(value) => {
          const nextParams = new URLSearchParams(searchParams)
          if (value) nextParams.set('q', value)
          else nextParams.delete('q')
          setSearchParams(nextParams, { replace: true })
        }} /></div>
        <div className="activity-filters">
          <Selector label="Category" className="activity-filter" value={categoryFilter} options={[{ value: ALL_CATEGORIES, label: 'All categories' }, ...(snapshot.categories).map((category) => ({ value: category.id, label: category.name }))]} onChange={(value) => setFilter('category', value && value !== ALL_CATEGORIES ? value : null)} />
          <Selector label="Date range" className="activity-filter" value={range} options={rangeOptions} onChange={(value) => setFilter('range', value && value !== 'ALL' ? value : null)} />
          {filtersActive && <Button label="Clear filters" className="button button-small button-quiet" variant="ghost" type="button" onClick={() => setSearchParams(new URLSearchParams(), { replace: true })} />}
        </div>
        {error && <p className="inline-alert" role="alert"><Icon name="warning" size={17} />{error}</p>}
        {deleteMessage && <div className="undo-notice"><span role="status">{deleteMessage}</span>{undoTransaction && <Button label="Undo" className="button button-small button-quiet" variant="ghost" type="button" onClick={() => void undoDelete()} isDisabled={deleting} />}</div>}
        {transactions.length === 0 ? <EmptyState className="empty-state" icon={<span className="empty-icon"><Icon name="receipt" size={23} /></span>} title="No expenses recorded" description="Add an actual expense when money leaves your account. Safe to spend recalculates as soon as it is saved." actions={<Button label="Add an expense" className="button button-secondary" variant="secondary" type="button" onClick={() => { setEditing(null); setFormOpen(true) }} icon={<Icon name="plus" size={17} />}></Button>} /> : matchingTransactions.length === 0 ? <EmptyState className="empty-state" icon={<span className="empty-icon"><Icon name="activity" size={23} /></span>} title="No matches" description="Try another description, category or date range." /> : <div className="transaction-list">
          {dayGroups.map((group) => <section key={group.date} className="activity-day" aria-label={dayLabel(group.date, today)}>
            <div className="activity-day-header"><strong>{dayLabel(group.date, today)}</strong><span>−{formatIdr(group.total)}</span></div>
            {group.items.map((transaction) => <TransactionRow key={transaction.id} transaction={transaction} categoryName={categoryNames.get(transaction.categoryId) ?? 'Uncategorized'} onEdit={(item) => { setEditing(item); setFormOpen(true) }} onDelete={setConfirmingTransaction} deleteDisabled={deleting || Boolean(undoTransaction)} />)}
          </section>)}
        </div>}
        <RecordPagination count={matchingTransactions.length} page={currentPage} onPageChange={setPage} />
      </section>
      <TransactionForm open={formOpen} initial={editing} onClose={() => { setFormOpen(false); setEditing(null) }} />
      <ExportPdfDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      <ConfirmationDialog
        open={confirmingTransaction !== null}
        title={confirmingTransaction ? `Delete “${confirmingTransaction.description}”?` : 'Delete expense?'}
        description="You can undo this deletion for 10 seconds."
        confirmLabel="Delete expense"
        onClose={() => setConfirmingTransaction(null)}
        onConfirm={() => {
          if (!confirmingTransaction) return
          const transaction = confirmingTransaction
          setConfirmingTransaction(null)
          void deleteTransaction(transaction)
        }}
      />
    </>
  )
}
