import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Stack } from '@astryxdesign/core/Stack'
import { Heading, Text } from '@astryxdesign/core/Text'
import { Token } from '@astryxdesign/core/Token'
import type { BudgetProposal, Category, RecommendationItem } from '@kinsen/budget-domain'
import { formatDate } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'

type TokenColor = 'green' | 'orange' | 'blue' | 'gray'
const reasonToken: Record<RecommendationItem['reason'], { label: string; color: TokenColor }> = {
  COMMITTED: { label: 'Due next cycle', color: 'blue' },
  OVERSPENT: { label: 'Needs more', color: 'orange' },
  UNDERUSED: { label: 'Can lower', color: 'green' },
  UNCHANGED: { label: 'On target', color: 'gray' },
  NO_DATA: { label: 'No history', color: 'gray' },
}

function evidenceText(item: RecommendationItem): string {
  if (item.reason === 'NO_DATA') return 'Not enough spending yet, so it stays as is.'
  if (item.reason === 'COMMITTED') return `${formatIdr(item.suggested)} of bills and subscriptions are due.`
  const base = `Spent ${formatIdr(item.evidence.spent)} of ${formatIdr(item.evidence.allocation)}`
  const notes = [item.evidence.windows > 1 ? `averaged over ${item.evidence.windows} months` : '', item.outlierAdjusted ? 'one large payment not repeated' : '', item.capped ? 'change limited to 25%' : '', item.scaled ? 'trimmed to fit your total' : ''].filter(Boolean)
  return notes.length ? `${base} · ${notes.join(' · ')}` : base
}

interface BudgetProposalCardProps {
  proposal: BudgetProposal
  categories: readonly Category[]
  onApply: () => void
  onDismiss: () => void
}

/** End-of-cycle suggestion. Applying only fills the form below; nothing is saved until the person saves. */
export function BudgetProposalCard({ proposal, categories, onApply, onDismiss }: BudgetProposalCardProps) {
  const names = new Map(categories.map((category) => [category.id, category.name]))
  const changes = proposal.items.filter((item) => item.delta !== 0)
  if (changes.length === 0) return null
  const delta = proposal.totalSuggested - proposal.totalCurrent
  return (
    <Card className="budget-proposal" aria-labelledby="budget-proposal-title">
      <Stack gap={3}>
        <Stack gap={1}>
          <Text type="label">SUGGESTED UPDATE</Text>
          <Heading level={2} id="budget-proposal-title">{proposal.rollsForward ? 'Ready for next cycle?' : 'Tune this cycle'}</Heading>
          <Text type="supporting">Based on your spending from {formatDate(proposal.basis.startDate)} to {formatDate(proposal.basis.endDate)}.{proposal.rollsForward ? ` Applying also sets the dates to ${formatDate(proposal.target.startDate)} — ${formatDate(proposal.target.endDate)}.` : ''}</Text>
        </Stack>
        <Stack as="ul" gap={2} className="budget-proposal-list">
          {changes.map((item) => (
            <li key={item.categoryId}>
              <Stack direction="horizontal" align="center" justify="between" gap={3}>
                <Stack gap={0}>
                  <Stack direction="horizontal" align="center" gap={2}>
                    <Text weight="semibold">{names.get(item.categoryId) ?? 'Category'}</Text>
                    <Token label={reasonToken[item.reason].label} color={reasonToken[item.reason].color} size="sm" />
                  </Stack>
                  <Text type="supporting">{evidenceText(item)}</Text>
                </Stack>
                <Stack gap={0} align="end">
                  <Text weight="semibold">{formatIdr(item.suggested)}</Text>
                  <Text type="supporting">{item.delta > 0 ? '+' : '−'}{formatIdr(Math.abs(item.delta))}</Text>
                </Stack>
              </Stack>
            </li>
          ))}
        </Stack>
        <Text type="supporting">
          {proposal.overTotal > 0 ? `Commitments alone are ${formatIdr(proposal.overTotal)} over your total. Raise the total to fit.` : `Plan total ${delta === 0 ? 'stays' : delta > 0 ? `grows by ${formatIdr(delta)} to` : `drops by ${formatIdr(-delta)} to`} ${formatIdr(proposal.totalSuggested)}${proposal.unallocated > 0 ? `; ${formatIdr(proposal.unallocated)} stays as Cold money` : ''}.`}
        </Text>
        <Stack direction="horizontal" gap={2}>
          <Button label="Use these amounts" variant="primary" type="button" onClick={onApply} />
          <Button label="Not now" variant="ghost" type="button" onClick={onDismiss} />
        </Stack>
        <Text type="supporting">This only fills the form below. Review it, then save.</Text>
      </Stack>
    </Card>
  )
}
