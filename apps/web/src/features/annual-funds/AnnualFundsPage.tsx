import { useMemo, type CSSProperties } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { Stack } from '@astryxdesign/core/Stack'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Heading, Text } from '@astryxdesign/core/Text'
import { calculateAnnualFunds, type AnnualFund } from '@kinsen/budget-domain'
import { formatDate, localToday } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'
import { ExplainerDialog } from '../../shared/components/ExplainerDialog'
import { Icon } from '../../shared/components/Icon'
import { PageSkeleton } from '../../shared/components/PageSkeleton'
import { LoadErrorState, PageHeader } from '../../shared/components/Primitives'
import { useBudgetStore } from '../../shared/state/budget-store'

/** Funds due within this many days are flagged as urgent. */
const URGENT_DAYS = 60

function urgency(fund: AnnualFund) {
  if (fund.overdue) return { variant: 'error' as const, label: 'Overdue' }
  return fund.daysUntilDue < URGENT_DAYS
    ? { variant: 'warning' as const, label: 'Due soon' }
    : { variant: 'success' as const, label: 'On track' }
}

const progressColor = { error: 'var(--rust)', warning: 'var(--lime-dark)', success: 'var(--green)' } as const

/** Share of the year already elapsed toward the due date; a missed bill is a full bar. */
function elapsedShare(fund: AnnualFund) {
  return fund.overdue ? 100 : Math.min(100, Math.max(0, (365 - fund.daysUntilDue) / 365 * 100))
}

function daysLeft(fund: AnnualFund) {
  const days = Math.abs(fund.daysUntilDue)
  const unit = days === 1 ? 'day' : 'days'
  return fund.overdue ? `${days} ${unit} overdue` : fund.daysUntilDue === 0 ? 'Due today' : `${days} ${unit} left`
}

function monthsLeft(fund: AnnualFund) {
  return fund.monthsUntilDue === 1 ? '1 month left' : `${fund.monthsUntilDue} months left`
}

/** Sinking funds for yearly bills, derived from yearly planned expenses. */
export function AnnualFundsPage() {
  const status = useBudgetStore((state) => state.status)
  const initialize = useBudgetStore((state) => state.initialize)
  const snapshot = useBudgetStore((state) => state.snapshot)
  const today = localToday()
  const summary = useMemo(() => snapshot ? calculateAnnualFunds(snapshot, today) : null, [snapshot, today])

  if (status === 'loading') return <PageSkeleton variant="list" label="Loading your annual funds" />
  if (status === 'error') return <LoadErrorState onRetry={() => void initialize()} />
  const funds = summary?.funds ?? []
  const next = funds[0]

  return (
    <Stack as="div" gap={0}>
      <PageHeader eyebrow="SINKING FUNDS" title="Annual funds" description="Big yearly bills like insurance, vehicle tax, school fees and Eid, spread into small monthly amounts." />
      {funds.length > 0 && <Stack as="div" className="stat-grid three-stats annual-fund-stats">
        <article className="stat-card stat-card-primary">
          <span className="stat-label">Set aside each month</span>
          <strong>{formatIdr(summary?.totalMonthlySetAside ?? 0)}</strong>
          <span className="stat-detail">Set this aside each month so nothing surprises you</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">Total per year</span>
          <strong>{formatIdr(summary?.totalAnnual ?? 0)}</strong>
          <span className="stat-detail">{funds.length} yearly {funds.length === 1 ? 'bill' : 'bills'}</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">{next?.overdue ? 'Overdue now' : 'Next due'}</span>
          <strong>{next ? next.name : 'Nothing due'}</strong>
          <span className="stat-detail">{next ? `${formatDate(next.nextDueDate)} · ${daysLeft(next)}` : 'Add a yearly commitment to start'}</span>
        </article>
      </Stack>}
      <section className="section-block annual-fund-section">
        <Stack as="div" direction="horizontal" justify="between" align="center" className="section-heading">
          <Stack as="div" gap={0}><p className="eyebrow">NEXT DUE FIRST</p><Heading level={2}>Your yearly bills</Heading></Stack>
          <ExplainerDialog triggerLabel="How is this calculated?" title="How is this calculated?" description="Annual funds, using your own yearly commitments.">
            <Stack gap={3}>
              <Text>Each yearly commitment is a bill you will have to pay once a year. We count the months until its next due date and divide what is still unpaid by that number, rounded up to the next rupiah.</Text>
              <Text type="supporting">An unpaid bill whose date passed in the last 60 days stays at the top as overdue, with the full amount to pay now. Months left is days until the due date divided by 30.44, rounded up, and never less than 1. If you already paid this year’s bill from the Commitments page, it moves on to next year’s date. A bill that is part-paid only counts the unpaid rest.</Text>
            </Stack>
          </ExplainerDialog>
        </Stack>
        {funds.length === 0 ? (
          <EmptyState
            className="empty-state"
            icon={<span className="empty-icon"><Icon name="clock" size={23} /></span>}
            title="No yearly commitments yet"
            description="Add a commitment that repeats yearly and it will show up here with the monthly amount to set aside, so the bill never catches you off guard."
            actions={<Stack gap={3} align="center">
              <Button label="Add a yearly commitment" variant="primary" href="/commitments" icon={<Icon name="plus" size={16} aria-hidden="true" />} />
              <Text type="supporting">Good fits: insurance, vehicle tax, school fees, Eid. Choose “Yearly” when you set the repeat.</Text>
            </Stack>}
          />
        ) : (
          <Stack as="ul" gap={0} className="annual-fund-list">
            {funds.map((fund) => {
              const dot = urgency(fund)
              return (
                <li key={fund.plannedExpenseId} className={`annual-fund-row annual-fund-${dot.variant}`}>
                  <Stack direction="horizontal" align="start" gap={3}>
                    <StatusDot variant={dot.variant} label={dot.label} />
                    <Stack gap={0} className="annual-fund-main">
                      <Text weight="semibold">{fund.name}</Text>
                      <Text type="supporting" className={fund.overdue ? 'annual-fund-late' : undefined}>{fund.overdue ? `Overdue since ${formatDate(fund.nextDueDate)}` : `Due ${formatDate(fund.nextDueDate)} · ${monthsLeft(fund)}`}</Text>
                      <Text type="supporting">{formatIdr(fund.amount)} per year{fund.alreadyPaidThisCycle > 0 ? ` · ${formatIdr(fund.alreadyPaidThisCycle)} paid` : ''}</Text>
                    </Stack>
                    <Stack gap={0} align="end" className="annual-fund-amount">
                      <Text weight="semibold">{formatIdr(fund.monthlySetAside)}</Text>
                      <Text type="supporting">to set aside monthly</Text>
                    </Stack>
                  </Stack>
                  <Stack direction="horizontal" align="center" gap={3} className="annual-fund-progress">
                    <ProgressBar className="app-progress-bar" value={elapsedShare(fund)} label={`Time until ${fund.name} is due`} style={{ '--color-accent': progressColor[dot.variant] } as CSSProperties} isLabelHidden />
                    <Text type="supporting" className="annual-fund-days">{daysLeft(fund)}</Text>
                  </Stack>
                </li>
              )
            })}
          </Stack>
        )}
      </section>
    </Stack>
  )
}
