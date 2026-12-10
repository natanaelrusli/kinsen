import { Stack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import type { BudgetOverview, SafeToSpendResult } from '@kinsen/budget-domain'
import { formatIdr } from '../../shared/format/money'
import { ExplainerDialog } from '../../shared/components/ExplainerDialog'

/** Shows how Safe to Spend Today is worked out, using the user's own numbers. */
export function SafeToSpendExplainer({ overview, safe }: { overview: BudgetOverview; safe?: SafeToSpendResult }) {
  const period = overview.snapshot.period
  if (!period) return null
  const { actualSpent, outstandingCommitments, protectedReserve, remainingDays } = overview
  const left = period.totalAmount - actualSpent - outstandingCommitments - protectedReserve
  const tomorrow = remainingDays > 1 ? Math.max(0, Math.floor(left / (remainingDays - 1))) : null
  const rows: [string, string, string][] = [
    ['Total budget', formatIdr(period.totalAmount), ''],
    ['Already spent', `− ${formatIdr(actualSpent)}`, ''],
    ['Unpaid commitments', `− ${formatIdr(outstandingCommitments)}`, 'Bills and subscriptions still to pay'],
    ['Cold money', `− ${formatIdr(protectedReserve)}`, ''],
  ]
  return (
    <ExplainerDialog triggerLabel="How is this calculated?" title="How is this calculated?" description="Safe to spend today, using your own numbers." triggerClassName="safe-explainer">
      <Stack className="safe-explainer-body" gap={3}>
        <Stack as="dl" className="safe-explainer-rows" gap={0}>
          {rows.map(([label, value, hint]) => (
            <Stack key={label} direction="horizontal" justify="between" gap={3} className="safe-explainer-row">
              <dt>{label}{hint && <small>{hint}</small>}</dt>
              <dd>{value}</dd>
            </Stack>
          ))}
          <Stack direction="horizontal" justify="between" gap={3} className="safe-explainer-row is-total"><dt>Left to spend</dt><dd>{formatIdr(Math.max(0, left))}</dd></Stack>
          <Stack direction="horizontal" justify="between" gap={3} className="safe-explainer-row"><dt>÷ Days left (including today)</dt><dd>{remainingDays}</dd></Stack>
          <Stack direction="horizontal" justify="between" gap={3} className="safe-explainer-row is-total"><dt>{safe?.cashCap != null ? 'Your plan allows' : 'Safe to spend today'}</dt><dd>{formatIdr(overview.safeToSpendToday)}</dd></Stack>
          {safe?.cashCap != null && <>
            <Stack direction="horizontal" justify="between" gap={3} className="safe-explainer-row"><dt>Daily-use cash cap<small>(Cash − unpaid commitments) ÷ days left, as of {safe.cashAsOf}</small></dt><dd>{formatIdr(safe.cashCap)}</dd></Stack>
            <Stack direction="horizontal" justify="between" gap={3} className="safe-explainer-row is-total"><dt>Safe to spend today<small>The lower of the two</small></dt><dd>{formatIdr(safe.amount)}</dd></Stack>
          </>}
        </Stack>
        <Text type="supporting" className="safe-explainer-note">
          It is recalculated every day. Spend less than this today and the leftover is shared across the remaining days, so tomorrow’s number is higher{tomorrow !== null ? ` (about ${formatIdr(tomorrow)} if you spend nothing more today)` : ''}. Spend more and it drops. Paying a bill you already set aside money for does not change it, and it never goes below zero.
        </Text>
      </Stack>
    </ExplainerDialog>
  )
}
