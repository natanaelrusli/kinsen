import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Stack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useMemo, useState, type CSSProperties } from 'react'
import { Link } from '@astryxdesign/core/Link'
import type { Transaction } from '@kinsen/budget-domain'
import { compareTransactionsNewestFirst, formatDate } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'
import { Icon } from '../../shared/components/Icon'
import { LoadErrorState } from '../../shared/components/Primitives'
import { PageSkeleton } from '../../shared/components/PageSkeleton'
import { ConfirmationDialog } from '../../shared/components/ConfirmationDialog'
import { TransactionForm } from '../transactions/TransactionForm'
import { TransactionRow } from '../transactions/TransactionRow'
import { useUndoableTransactionDelete } from '../transactions/useUndoableTransactionDelete'
import { useBudgetStore } from '../../shared/state/budget-store'
import { useSubscriptionStore } from '../subscriptions/subscription-store'
import { calculateFinancialPosition, calculateSafeToSpend, spendingAverages, summarizeSubscriptions, type DayTypeAverage } from '@kinsen/budget-domain'
import { localToday } from '../../shared/format/date'
import { useIsMobile } from '../../shared/hooks/use-is-mobile'
import { useAssetStore } from '../../shared/state/asset-store'
import { useSettingsStore } from '../../shared/state/settings-store'

import { useGoldPriceRefresh } from '../assets/useGoldPriceRefresh'
import { GoldValueStatus, valuationOrder } from '../assets/GoldValueDetails'
import { CategoryIcon } from '../../shared/components/CategoryIcon'
import { OverBudgetRecovery } from './OverBudgetRecovery'
import { ColdMoneyExpenseDialog } from './ColdMoneyExpenseDialog'
import { ExplainerDialog } from '../../shared/components/ExplainerDialog'
import { SafeToSpendExplainer } from './SafeToSpendExplainer'
import { NeedsAttentionCard } from './NeedsAttentionCard'
import { WeeklyPaceCard } from './WeeklyPaceCard'
const CATEGORY_PULSE_LIMIT = 5

function AverageMetric({ label, average, target, includeCommitments }: { label: string; average: DayTypeAverage; target: number | null; includeCommitments: boolean }) {
  // The headline follows the setting; targets are compared against that same headline.
  const headline = includeCommitments ? average.average : average.everydayAverage
  const difference = target === null ? 0 : headline - target
  return (
    <article>
      <span>{label}</span>
      <strong>{average.days === 0 ? '–' : formatIdr(headline)}</strong>
      {target === null
        ? <span>{average.days === 0 ? 'No days yet' : `per day · ${average.days} ${average.days === 1 ? 'day' : 'days'}`}</span>
        : <span className={average.days > 0 ? difference > 0 ? 'average-over' : 'average-under' : undefined}>{average.days === 0 ? `Target ${formatIdr(target)}` : difference > 0 ? `${formatIdr(difference)} over ${formatIdr(target)} target` : `${formatIdr(-difference)} under ${formatIdr(target)} target`}</span>}
      {average.commitmentSpent > 0 && (includeCommitments
        ? <span className="average-everyday"><strong>{formatIdr(average.everydayAverage)}</strong> without commitments</span>
        : <span className="average-everyday"><strong>{formatIdr(average.average)}</strong> with commitments</span>)}
    </article>
  )
}

const healthCopy = {
  ON_TRACK: { label: 'On track', detail: 'Your Cold money and current plans fit inside this period.', icon: 'check' as const },
  AT_RISK: { label: 'Needs attention', detail: 'Spending and unpaid commitments are using protected room.', icon: 'warning' as const },
  OVER_BUDGET: { label: 'Over budget', detail: 'Actual or category spending has moved beyond its allocation.', icon: 'warning' as const },
  ENDED: { label: 'Period ended', detail: 'This budget period has passed. Start a new period to plan ahead.', icon: 'clock' as const },
  NOT_STARTED: { label: 'Starts soon', detail: 'Your plan is ready. Safe-to-spend uses the full period length.', icon: 'clock' as const },
}

export function DashboardPage() {
  const isMobile = useIsMobile()
  const status = useBudgetStore((state) => state.status)
  const initialize = useBudgetStore((state) => state.initialize)
  const snapshot = useBudgetStore((state) => state.snapshot)
  const overview = useBudgetStore((state) => state.overview)
  const runMutation = useBudgetStore((state) => state.runMutation)
  const [coldExpenseOpen, setColdExpenseOpen] = useState(false)
  const assetStatus = useAssetStore((state) => state.status)
  const assetData = useAssetStore((state) => state.data)
  const subscriptions = useSubscriptionStore((state) => state.subscriptions)
  const { online } = useGoldPriceRefresh()
  const goldErrors = useAssetStore(state => state.goldErrors)
  const goldHoldings = assetData.assets.filter(asset => asset.goldPricing && !asset.archivedAt && asset.createdAt <= (overview?.today ?? localToday()))
  const dashboardSections = useSettingsStore((state) => state.dashboardSections)
  const assetPosition = useMemo(() => calculateFinancialPosition(assetData, overview?.today ?? localToday()), [assetData, overview?.today])
  const safeToSpend = useMemo(() => overview ? calculateSafeToSpend(overview, assetData) : null, [overview, assetData])
  const subscriptionSummary = useMemo(() => snapshot && overview ? summarizeSubscriptions({ ...snapshot, subscriptions }, overview.today) : null, [snapshot, overview, subscriptions])
  const weekdayTarget = useSettingsStore((state) => state.weekdayAverageTarget)
  const weekendTarget = useSettingsStore((state) => state.weekendAverageTarget)
  const includeCommitments = useSettingsStore((state) => state.averageIncludesCommitments)
  const averages = useMemo(() => snapshot && overview ? spendingAverages(snapshot, overview.today) : null, [snapshot, overview])
  const hasActiveLiabilities = assetData.liabilities.some((liability) => !liability.archivedAt)
  const [formOpen, setFormOpen] = useState(false)
  const [showAllCategories, setShowAllCategories] = useState(false)
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [confirmingTransaction, setConfirmingTransaction] = useState<Transaction | null>(null)
  const { error, message: deleteMessage, undoTransaction, deleting, deleteTransaction, undoDelete } = useUndoableTransactionDelete(runMutation)
  const recentTransactions = useMemo(() => (snapshot?.transactions ?? []).slice().sort(compareTransactionsNewestFirst).slice(0, 4), [snapshot?.transactions])
  // Largest spenders first; the rest sit behind "Show more" so the card stays short.
  const rankedCategories = [...(overview?.categorySummaries ?? [])].sort((a, b) => b.spent - a.spent)
  const visibleCategories = showAllCategories ? rankedCategories : rankedCategories.slice(0, CATEGORY_PULSE_LIMIT)
  const hiddenCategoryCount = Math.max(0, rankedCategories.length - CATEGORY_PULSE_LIMIT)
  if (status === 'loading') return <PageSkeleton variant="overview" label="Loading your budget" />
  if (status === 'error' || !snapshot || !overview) return <LoadErrorState onRetry={() => void initialize()} />

  const period = snapshot.period
  const health = healthCopy[overview.health]
  const remainingBudget = period ? Math.max(0, period.totalAmount - overview.actualSpent) : 0
  const subscriptionReserved = overview.occurrences.filter((item) => item.subscriptionId).reduce((sum, item) => sum + item.outstandingAmount, 0)
  const upcoming = overview.upcomingCommitments.filter((item) => item.outstandingAmount > 0).slice(0, 3)


  return (
    <div className="dashboard-page">
      <Stack direction="horizontal" justify="end" gap={2} paddingBlockEnd={3}>
        {!isMobile && <Button label="New expense" className="button button-primary" variant="primary" type="button" onClick={() => { setEditing(null); setFormOpen(true) }} icon={<Icon name="plus" size={18} />} />}
        <Button label="Customize dashboard" variant="ghost" href="/settings?section=dashboard" icon={<Icon name="settings" />} />
      </Stack>
      {snapshot.period?.isSample && <div className="starter-ribbon"><span className="starter-spark"><Icon name="wallet" size={16} /></span><span><strong>Starter budget</strong> — replace these examples with your own plan when you’re ready.</span><Link color="inherit" href="/budget">Set up my budget <Icon name="arrow" size={15} /></Link></div>}
      {error && <p className="inline-alert" role="alert"><Icon name="warning" size={17} />{error}</p>}
      {deleteMessage && <div className="undo-notice"><span role="status">{deleteMessage}</span>{undoTransaction && <Button label="Undo" className="button button-small button-quiet" variant="ghost" type="button" onClick={() => void undoDelete()} isDisabled={deleting} />}</div>}
      <div className="dashboard-top-grid">
        <section className="safe-card" aria-labelledby="safe-title">
          <div className="safe-card-top"><span className="safe-kicker"><span className="safe-indicator" />Safe to spend today</span><Link color="inherit" href="/budget" aria-label="Review budget period"><Icon name="external" size={17} /></Link></div>
          <h2 id="safe-title">{formatIdr(safeToSpend?.amount ?? overview.safeToSpendToday)}</h2>
          <p>Without touching your Cold money or money already promised{subscriptionReserved > 0 ? <>, including <strong>{formatIdr(subscriptionReserved)}</strong> of unpaid subscriptions</> : null}.</p>
          {safeToSpend?.limitedByCash && <p className="safe-cash-limit" role="status">Limited by your daily-use cash ({formatIdr(safeToSpend.dailyUseCash)} as of {formatDate(safeToSpend.cashAsOf!, { day: 'numeric', month: 'short' })}). Your plan allows {formatIdr(safeToSpend.plan)}.</p>}
          {safeToSpend && safeToSpend.cardBills > 0 && <p className="safe-cash-limit" role="status">Includes {formatIdr(safeToSpend.cardBills)} of credit card bills due before this period ends.</p>}
          <SafeToSpendExplainer overview={overview} safe={safeToSpend ?? undefined} />
          <div className="safe-card-bottom"><span><Icon name="calendar" size={15} />{overview.remainingDays} {overview.remainingDays === 1 ? 'day' : 'days'} left in this period</span><span>{period ? `${formatDate(period.startDate, { day: 'numeric', month: 'short' })} – ${formatDate(period.endDate, { day: 'numeric', month: 'short' })}` : 'Set a budget period'}</span></div>
        </section>
        <section className={`health-card health-${overview.health.toLowerCase().replace('_', '-')}`} aria-labelledby="health-title">
          <div className="health-icon"><Icon name={health.icon} size={19} /></div>
          <div><p className="eyebrow">BUDGET HEALTH</p><h2 id="health-title">{health.label}</h2><p>{health.detail}</p></div>
          <Link color="inherit" href="/budget" className="health-link">Review plan <Icon name="arrow" size={15} /></Link>
        </section>
      </div>
      {overview.health === 'OVER_BUDGET' && <OverBudgetRecovery overview={overview} />}
      {period && <ColdMoneyExpenseDialog open={coldExpenseOpen} period={period} categories={snapshot.categories} onClose={() => setColdExpenseOpen(false)} />}
      {dashboardSections.attention && <NeedsAttentionCard />}
      <WeeklyPaceCard snapshot={snapshot} today={overview.today} />

      {dashboardSections.summary && <section className="stat-grid three-stats dashboard-stats" aria-label="Budget summary">
        <article className="stat-card"><span className="stat-label">Actual spending</span><strong>{formatIdr(overview.actualSpent)}</strong><span className="stat-detail">{period ? `of ${formatIdr(period.totalAmount)} total` : 'This period'}</span><ProgressBar className="app-progress-bar" value={period ? overview.actualSpent / period.totalAmount * 100 : 0} label="Actual spending as a portion of total budget" style={{'--color-accent': 'var(--green)'} as CSSProperties} isLabelHidden /></article>
        <article className="stat-card"><span className="stat-label">Outstanding commitments</span><strong>{formatIdr(overview.outstandingCommitments)}</strong><span className="stat-detail">Only unpaid amounts are reserved</span><Link color="inherit" className="stat-link" href="/commitments">See what’s coming <Icon name="arrow" size={14} /></Link></article>
        <article className="stat-card"><span className="stat-label">Cold money</span><strong>{formatIdr(overview.protectedReserve)}</strong><span className="stat-detail">Kept out of today’s spending number</span><span className="reserve-status"><Icon name="check" size={14} />Protected</span>{period && period.reserveAmount > 0 && <Button label="Spend from Cold money" variant="ghost" size="sm" type="button" onClick={() => setColdExpenseOpen(true)} />}</article>
      </section>}
      {dashboardSections.overview && subscriptionSummary && <section className="section-block dashboard-assets-summary" aria-labelledby="dashboard-overview-title">
        <div className="section-heading"><div><p className="eyebrow">AT A GLANCE</p><h2 id="dashboard-overview-title">Spending overview</h2></div><Link className="text-link" color="inherit" href="/subscriptions">Subscriptions <Icon name="arrow" size={15} /></Link></div>
        <div className="dashboard-assets-metrics">
          <article><span>Spent this period</span><strong>{formatIdr(overview.actualSpent)}</strong></article>
          <article><span>Subscriptions / month</span><strong>{formatIdr(Math.round(subscriptionSummary.monthlyCostIdr))}</strong><span>{subscriptionSummary.activeCount} active</span></article>
          <article><span>Still to pay</span><strong>{formatIdr(overview.outstandingCommitments)}</strong><span>{overview.upcomingCommitments.filter((item) => item.outstandingAmount > 0).length} commitments</span></article>
          <article><span>Due in 7 days</span><strong>{formatIdr(subscriptionSummary.upcoming7Days.reduce((sum, item) => sum + item.outstandingAmount, 0))}</strong><span>Subscription renewals</span></article>
        </div>
        {averages && <div className="dashboard-assets-metrics dashboard-average-metrics" role="group" aria-label="Average daily spending">
          <AverageMetric label="Average per day" average={averages.overall} target={null} includeCommitments={includeCommitments} />
          <AverageMetric label="Weekday average" average={averages.weekday} target={weekdayTarget} includeCommitments={includeCommitments} />
          <AverageMetric label="Weekend average" average={averages.weekend} target={weekendTarget} includeCommitments={includeCommitments} />
        </div>}
        <p className="dashboard-assets-note">
          {averages && averages.overall.commitmentSpent > 0
            ? includeCommitments
              ? <>Averages include <strong>{formatIdr(averages.overall.commitmentSpent)}</strong> paid toward commitments; “without commitments” shows your everyday pace. </>
              : <>Averages leave out <strong>{formatIdr(averages.overall.commitmentSpent)}</strong> paid toward commitments; “with commitments” shows the full amount. </>
            : <>No commitment payments this period, so these averages are all everyday spending.</>}
        </p>
        <ExplainerDialog triggerLabel="How are these calculated?" title="How are these calculated?" description="Daily averages for this budget period.">
            <Stack gap={3}>
              <Text type="supporting">Every day of the period so far counts, including days with no spending. Weekday and weekend averages split those days by type.</Text>
              <Text type="supporting">{averages && averages.overall.commitmentSpent > 0
                ? `Paying a commitment such as a bill or subscription adds to the day it was paid, which can make that day look expensive. ${formatIdr(averages.overall.commitmentSpent)} of your spending this period was commitment payments. The “without commitments” figures leave those out so they show your everyday pace.`
                : 'Commitment payments (bills and subscriptions) would be left out of the “without commitments” figures, but none have been paid this period.'}</Text>
              <Text type="supporting">Daily targets are compared against the average shown, so they follow your “Include commitments” setting.</Text>
              <Link color="inherit" href="/settings?section=dashboard">Set daily targets</Link>
            </Stack>
        </ExplainerDialog>
      </section>}
      {dashboardSections.assets && assetStatus === 'ready' && <section className="section-block dashboard-assets-summary" aria-labelledby="dashboard-assets-title">
        <div className="section-heading"><div><p className="eyebrow">FINANCIAL POSITION</p><h2 id="dashboard-assets-title">Your assets</h2><p className="dashboard-assets-note">Only daily-use cash can lower Safe to Spend Today, never raise it.</p></div><Link className="text-link" color="inherit" href="/assets">View assets <Icon name="arrow" size={15} /></Link></div>
        <div className="dashboard-assets-metrics">
          <article><span>Total assets</span><strong>{formatIdr(assetPosition.totalAssets)}</strong></article>
          <article><span>Daily-use cash</span><strong>{formatIdr(assetPosition.dailyUseCash)}</strong></article>
          <article><span>Protected savings</span><strong>{formatIdr(assetPosition.protectedSavings)}</strong></article>
          <article><span>Investments</span><strong>{formatIdr(assetPosition.investmentValue)}</strong></article>
          {hasActiveLiabilities && assetPosition.netWorth !== null && <article className="assets-metric-offset"><span>Net worth</span><strong>{formatIdr(assetPosition.netWorth)}</strong></article>}
        </div>
        {assetPosition.netWorth === null && assetPosition.totalAssets === 0 && <p className="dashboard-assets-empty">Add assets or liabilities for a financial-position summary. These figures never change Safe to Spend Today.</p>}
        {goldHoldings.map(asset => <GoldValueStatus key={asset.id} today={overview.today} online={online} error={goldErrors[asset.id]} valuation={assetData.valuations.filter(item => item.assetId === asset.id && item.asOfDate <= overview.today).sort(valuationOrder).at(-1)} />)}
      </section>}

      {(dashboardSections.categories || dashboardSections.commitments) && <Stack gap={0} className={dashboardSections.categories && dashboardSections.commitments ? 'dashboard-content-grid' : undefined}>
        {dashboardSections.categories && <Card className="category-section" role="region" aria-labelledby="category-pulse-title" padding={5}>
          <div className="section-heading"><div><p className="eyebrow">WHERE IT GOES</p><h2 id="category-pulse-title">Category pulse</h2></div><Link className="text-link" color="inherit" href="/budget">Edit allocations <Icon name="arrow" size={15} /></Link></div>
          {overview.categorySummaries.length === 0 ? <EmptyState className="empty-state" icon={<span className="empty-icon"><Icon name="wallet" size={23} /></span>} title="Add your categories" description="Set flexible and planned categories to give your budget structure." actions={<Button label="Set up budget" className="button button-secondary" variant="secondary" href="/budget" />} /> : <div className="category-pulse-list">
            {visibleCategories.map(({ category, spent, committed, remainingAllocation, overspent }) => <article className="category-pulse" key={category.id}>
              <div className="category-pulse-heading"><CategoryIcon icon={category.icon} color={category.color} /><div><strong>{category.name}</strong><span>{category.mode === 'DAILY' ? 'Daily' : category.mode === 'PERIOD' ? 'Period' : 'Scheduled'} · {category.bucket.toLowerCase()}</span></div><strong className={overspent ? 'money-danger' : ''}>{formatIdr(spent)}</strong></div>
              <ProgressBar className="app-progress-bar" value={category.allocation ? spent / category.allocation * 100 : spent > 0 ? 100 : 0} label={`${category.name} allocation used`} style={{'--color-accent': overspent ? 'var(--rust)' : category.color} as CSSProperties} isLabelHidden />
              <div className="category-pulse-footer"><span>{overspent ? `Over allocation by ${formatIdr(-remainingAllocation)}` : `${formatIdr(Math.max(0, remainingAllocation))} allocation left`}</span>{committed > 0 && <span>{formatIdr(committed)} committed</span>}</div>
            </article>)}
          </div>}
          {hiddenCategoryCount > 0 && <Button label={showAllCategories ? 'Show fewer' : `Show ${hiddenCategoryCount} more`} variant="ghost" type="button" aria-expanded={showAllCategories} className="category-pulse-toggle" onClick={() => setShowAllCategories((open) => !open)} />}
        </Card>}

        {dashboardSections.commitments && <section className="section-block commitments-preview">
          <div className="section-heading"><div><p className="eyebrow">COMING UP</p><h2>Still to pay</h2></div><Link className="text-link" color="inherit" href="/commitments">All commitments <Icon name="arrow" size={15} /></Link></div>
          {upcoming.length === 0 ? <EmptyState className="empty-state" icon={<span className="empty-icon"><Icon name="check" size={23} /></span>} title="Nothing waiting" description="Your planned expenses will appear here, including overdue amounts." actions={<Link color="inherit" href="/commitments" className="text-link">Plan an expense <Icon name="arrow" size={15} /></Link>} /> : <div className="upcoming-list">
            {upcoming.map((occurrence) => <article className="upcoming-item" key={occurrence.id}><span className="upcoming-date"><strong>{formatDate(occurrence.dueDate, { day: 'numeric' })}</strong><small>{formatDate(occurrence.dueDate, { month: 'short' })}</small></span><div className="upcoming-main"><strong>{occurrence.name}</strong><span>{occurrence.dueDate < overview.today ? 'Overdue · still reserved' : `Due ${formatDate(occurrence.dueDate, { day: 'numeric', month: 'short' })}`}</span></div><strong className="upcoming-amount">{formatIdr(occurrence.outstandingAmount)}</strong></article>)}
          </div>}
          <div className="upcoming-footer"><span>Period budget left after actual spending</span><strong>{formatIdr(remainingBudget)}</strong></div>
        </section>}
      </Stack>}

      {dashboardSections.activity && <section className="section-block recent-section">
        <div className="section-heading"><div><p className="eyebrow">JUST RECORDED</p><h2>Recent activity</h2></div><Link className="text-link" color="inherit" href="/activity">View all activity <Icon name="arrow" size={15} /></Link></div>
        {recentTransactions.length === 0 ? <EmptyState className="empty-state" icon={<span className="empty-icon"><Icon name="receipt" size={23} /></span>} title="No expenses yet" description="Add spending when it happens; the safe-to-spend number will update instantly." actions={<Button label="Add an expense" className="button button-secondary" variant="secondary" type="button" onClick={() => setFormOpen(true)} icon={<Icon name="plus" size={17} />}></Button>} /> : <div className="transaction-list dashboard-transactions">
          {recentTransactions.map((transaction) => <TransactionRow key={transaction.id} transaction={transaction} categoryName={snapshot.categories.find((category) => category.id === transaction.categoryId)?.name ?? 'Uncategorized'} onEdit={(item) => { setEditing(item); setFormOpen(true) }} onDelete={setConfirmingTransaction} deleteDisabled={deleting || Boolean(undoTransaction)} />)}
        </div>}
      </section>}
      <TransactionForm open={formOpen} initial={editing} onClose={() => { setFormOpen(false); setEditing(null) }} />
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
    </div>
  )
}
