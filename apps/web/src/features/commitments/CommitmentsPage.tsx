import { Stack } from '@astryxdesign/core/Stack'
import { Button } from '@astryxdesign/core/Button'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { useState } from 'react'
import { useQuickAdd } from '../../shared/state/quick-add-store'
import type { PlannedExpense, PlannedOccurrence } from '@kinsen/budget-domain'
import { formatIdr } from '../../shared/format/money'
import { Icon } from '../../shared/components/Icon'
import { LoadErrorState, PageHeader } from '../../shared/components/Primitives'
import { PageSkeleton } from '../../shared/components/PageSkeleton'
import { useBudgetStore } from '../../shared/state/budget-store'
import { PlannedExpenseForm } from './PlannedExpenseForm'
import { CommitmentCard } from './CommitmentCard'
import { ConfirmationDialog } from '../../shared/components/ConfirmationDialog'
import { TransactionForm } from '../transactions/TransactionForm'

export function CommitmentsPage() {
  const status = useBudgetStore((state) => state.status)
  const initialize = useBudgetStore((state) => state.initialize)
  const snapshot = useBudgetStore((state) => state.snapshot)
  const overview = useBudgetStore((state) => state.overview)
  const runMutation = useBudgetStore((state) => state.runMutation)
  const [formOpen, setFormOpen] = useState(false)
  useQuickAdd('New commitment', () => { setEditing(null); setFormOpen(true) })
  const [editing, setEditing] = useState<PlannedExpense | null>(null)
  const [payingOccurrence, setPayingOccurrence] = useState<PlannedOccurrence | null>(null)
  const [confirmingExpense, setConfirmingExpense] = useState<PlannedExpense | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'overdue' | 'upcoming' | 'paid'>('all')

  if (status === 'loading') return <PageSkeleton variant="list" label="Loading your commitments" />
  if (status === 'error' || !snapshot || !overview) return <LoadErrorState onRetry={() => void initialize()} />
  const outstandingRows = overview.occurrences.filter((occurrence) => occurrence.outstandingAmount > 0)
  const overdueCount = outstandingRows.filter((occurrence) => occurrence.dueDate < overview.today).length
  const paidThisPeriod = overview.occurrences.reduce((sum, occurrence) => sum + occurrence.fulfilledAmount, 0)

  const stateOf = (occurrence: PlannedOccurrence) => occurrence.outstandingAmount === 0 ? 'paid' : occurrence.dueDate < overview.today ? 'overdue' : 'upcoming'
  const filters = [
    { value: 'all', label: 'All', count: overview.occurrences.length },
    { value: 'overdue', label: 'Overdue', count: overdueCount },
    { value: 'upcoming', label: 'Upcoming', count: outstandingRows.length - overdueCount },
    { value: 'paid', label: 'Paid', count: overview.occurrences.length - outstandingRows.length },
  ] as const
  // Overdue first, then by due date; paid items sink to the bottom.
  const rank = { overdue: 0, upcoming: 1, paid: 2 } as const
  const visibleOccurrences = overview.occurrences
    .filter((occurrence) => filter === 'all' || stateOf(occurrence) === filter)
    .sort((a, b) => rank[stateOf(a)] - rank[stateOf(b)] || a.dueDate.localeCompare(b.dueDate))

  async function deleteExpense(expense: PlannedExpense) {
    setError(null)
    try {
      await runMutation((useCases) => useCases.deletePlannedExpense(expense.id))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Commitment could not be deleted.')
    }
  }

  return (
    <Stack as="div" gap={0}>
      <PageHeader eyebrow="LOOKING AHEAD" title="Commitments" description="Bills, planned purchases, and recurring expenses — before they leave your account." actions={<Button label="New commitment" className="button button-primary" variant="primary" type="button" onClick={() => { setEditing(null); setFormOpen(true) }} icon={<Icon name="plus" size={18} />}></Button>} />
      <Stack as="div" className="stat-grid three-stats">
        <article className="stat-card"><span className="stat-label">Outstanding commitments</span><strong>{formatIdr(overview.outstandingCommitments)}</strong><span className="stat-detail">Still reserved from this period</span></article>
        <article className={`stat-card${overdueCount ? ' stat-card-warning' : ''}`}><span className="stat-label">Past due</span><strong>{overdueCount}</strong><span className="stat-detail">Unpaid commitments stay visible</span></article>
        <article className="stat-card"><span className="stat-label">Fulfilled so far</span><strong>{formatIdr(paidThisPeriod)}</strong><span className="stat-detail">Actual payments linked to plans</span></article>
      </Stack>
      {error && <p className="inline-alert" role="alert"><Icon name="warning" size={17} />{error}</p>}
      <section className="section-block commitments-section">
        <Stack as="div" direction="horizontal" className="section-heading"><Stack as="div" style={{ display: 'block' }}><p className="eyebrow">THIS BUDGET PERIOD</p><h2>Planned expenses</h2></Stack><span className="count-pill">{visibleOccurrences.length} of {overview.occurrences.length}</span></Stack>
        {overview.occurrences.length > 0 && <Stack as="div" direction="horizontal" className="commitment-filters" gap={2} role="group" aria-label="Filter commitments">
          {filters.map((item) => <Button key={item.value} label={`${item.label} · ${item.count}`} size="sm" variant={filter === item.value ? 'primary' : 'secondary'} type="button" aria-pressed={filter === item.value} onClick={() => setFilter(item.value)} />)}
        </Stack>}
        {overview.occurrences.length === 0 ? <EmptyState className="empty-state" icon={<span className="empty-icon"><Icon name="commitments" size={23} /></span>} title="Nothing planned yet" description="Add a bill or future purchase so Kinsen can reserve only what is still unpaid." actions={<Button label="Plan a commitment" className="button button-secondary" variant="secondary" type="button" onClick={() => { setEditing(null); setFormOpen(true) }} icon={<Icon name="plus" size={17} />}></Button>} /> : <Stack as="ul" className="commitment-list">
          {visibleOccurrences.map((occurrence) => {
            const expense = snapshot.plannedExpenses.find((item) => item.id === occurrence.plannedExpenseId) ?? null
            return <li key={occurrence.id}><CommitmentCard occurrence={occurrence} today={overview.today} categoryName={snapshot.categories.find((category) => category.id === occurrence.categoryId)?.name ?? 'Category'} onFulfill={setPayingOccurrence} onEdit={() => { setEditing(expense); setFormOpen(true) }} onDelete={() => setConfirmingExpense(expense)} /></li>
          })}
        </Stack>}
        {overview.occurrences.length > 0 && visibleOccurrences.length === 0 && <p className="commitment-filter-empty">Nothing here. Try another filter.</p>}
      </section>
      <PlannedExpenseForm open={formOpen} initial={editing} onClose={() => { setFormOpen(false); setEditing(null) }} />
      <TransactionForm open={Boolean(payingOccurrence)} linkedOccurrence={payingOccurrence ? { plannedExpenseId: payingOccurrence.plannedExpenseId, dueDate: payingOccurrence.dueDate } : null} onClose={() => setPayingOccurrence(null)} />
      <ConfirmationDialog
        open={confirmingExpense !== null}
        title={confirmingExpense ? `Delete “${confirmingExpense.name}”?` : 'Delete commitment?'}
        description={confirmingExpense && snapshot.transactions.some((transaction) => transaction.plannedExpenseId === confirmingExpense.id)
          ? 'Recorded transactions will stay, but their commitment links will be removed.'
          : 'This removes its future commitment occurrences.'}
        confirmLabel="Delete commitment"
        onClose={() => setConfirmingExpense(null)}
        onConfirm={() => {
          if (!confirmingExpense) return
          const expense = confirmingExpense
          setConfirmingExpense(null)
          void deleteExpense(expense)
        }}
      />
    </Stack>
  )
}
