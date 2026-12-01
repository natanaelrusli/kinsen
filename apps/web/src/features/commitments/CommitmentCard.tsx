import { Stack } from '@astryxdesign/core/Stack'
import { Button } from '@astryxdesign/core/Button'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import type { CSSProperties } from 'react'
import type { PlannedOccurrence } from '@kinsen/budget-domain'
import { formatDate } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'
import { Icon } from '../../shared/components/Icon'

type CommitmentCardProps = {
  occurrence: PlannedOccurrence
  today: string
  categoryName: string
  onFulfill: (occurrence: PlannedOccurrence) => void
  onEdit: () => void
  onDelete: () => void
}

const dayMs = 86_400_000
function whenLabel(dueDate: string, today: string) {
  const days = Math.round((Date.parse(dueDate) - Date.parse(today)) / dayMs)
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  return days > 0 ? `in ${days} days` : `${-days} ${days === -1 ? 'day' : 'days'} late`
}

export function CommitmentCard({ occurrence, today, categoryName, onFulfill, onEdit, onDelete }: CommitmentCardProps) {
  const complete = occurrence.outstandingAmount === 0
  const overdue = !complete && occurrence.dueDate < today
  const partial = occurrence.fulfilledAmount > 0 && !complete
  const status = complete ? 'Paid' : overdue ? 'Overdue' : partial ? 'Partially paid' : 'Upcoming'
  const progress = occurrence.amount === 0 ? 0 : occurrence.fulfilledAmount / occurrence.amount * 100
  return (
    <article className={`commitment-card${overdue ? ' is-overdue' : ''}${complete ? ' is-complete' : ''}`}>
      <Stack as="div" direction="horizontal" className="commitment-card-main" gap={3}>
        <Stack as="div" direction="horizontal" className="commitment-card-title" gap={2}>
          <span className={`commitment-state-icon${complete ? ' done' : overdue ? ' warning' : ''}`}>
            <Icon name={complete ? 'check' : overdue ? 'warning' : 'clock'} size={16} />
          </span>
          <Stack as="div" style={{ display: 'block' }} gap={0}>
            <h3>{occurrence.name}</h3>
            <p>{categoryName} <i aria-hidden="true">·</i> {occurrence.cadence ? `${occurrence.cadence.toLowerCase()} repeat` : 'One-time'}</p>
          </Stack>
        </Stack>
        <Stack as="div" className="commitment-card-due">
          <span>{overdue ? 'Was due' : 'Due'} {formatDate(occurrence.dueDate, { day: 'numeric', month: 'short' })}{!complete && <> · <em className={`commitment-when${overdue ? ' is-late' : ''}`}>{whenLabel(occurrence.dueDate, today)}</em></>}</span>
          <strong>{formatIdr(occurrence.amount)}</strong>
        </Stack>
      </Stack>
      <Stack as="div" direction="horizontal" className="commitment-progress-row" gap={2}>
        <ProgressBar className="app-progress-bar" value={progress} label={`${occurrence.name} fulfillment`} style={{ '--color-accent': complete ? 'var(--green)' : overdue ? 'var(--rust)' : 'var(--lime-dark)' } as CSSProperties} isLabelHidden />
        <span>{status}</span>
      </Stack>
      <Stack as="div" direction="horizontal" className="commitment-card-bottom" gap={2}>
        <span>{occurrence.fulfilledAmount > 0 ? `${formatIdr(occurrence.fulfilledAmount)} paid · ${formatIdr(occurrence.outstandingAmount)} left` : `${formatIdr(occurrence.outstandingAmount)} outstanding`}</span>
        <Stack as="div" direction="horizontal" className="row-actions" gap={1}>
          {!complete && <Button label={partial ? 'Add payment' : 'Record payment'} className="button button-small button-secondary" variant="secondary" type="button" onClick={() => onFulfill(occurrence)} />}
          <Button label={`Edit ${occurrence.name}`} className="icon-button" variant="ghost" type="button" aria-label={`Edit ${occurrence.name}`} onClick={onEdit} icon={<Icon name="edit" size={17} />} isIconOnly />
          <Button label={`Delete ${occurrence.name}`} className="icon-button danger-icon" variant="destructive" type="button" aria-label={`Delete ${occurrence.name}`} onClick={onDelete} icon={<Icon name="trash" size={17} />} isIconOnly />
        </Stack>
      </Stack>
    </article>
  )
}
