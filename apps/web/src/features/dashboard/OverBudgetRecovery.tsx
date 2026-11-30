import { useMemo, useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Link } from '@astryxdesign/core/Link'
import { Stack } from '@astryxdesign/core/Stack'
import { Switch } from '@astryxdesign/core/Switch'
import { applyRecoveryMoves, planRecovery, type BudgetOverview, type RecoveryMove } from '@kinsen/budget-domain'
import { formatIdr } from '../../shared/format/money'
import { Icon } from '../../shared/components/Icon'
import { CategoryIcon } from '../../shared/components/CategoryIcon'
import { useBudgetStore } from '../../shared/state/budget-store'

function sourceName(move: RecoveryMove, overview: BudgetOverview): string {
  if (move.from === 'RESERVE') return 'Protected reserve'
  return overview.snapshot.categories.find((category) => category.id === move.from)?.name ?? 'Another category'
}

/** Shows what is over budget and fixes it in one tap by moving spare allocation where it is needed. */
export function OverBudgetRecovery({ overview }: { overview: BudgetOverview }) {
  const runMutation = useBudgetStore((state) => state.runMutation)
  const saving = useBudgetStore((state) => state.saving)
  const [useReserve, setUseReserve] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [applying, setApplying] = useState<string | null>(null)
  const plan = useMemo(() => planRecovery(overview, { useReserve }), [overview, useReserve])
  const { period, categories } = overview.snapshot

  if (plan.needs.length === 0 && plan.reserveBreach === 0) return null

  async function apply(moves: RecoveryMove[], key: string) {
    if (!period) return
    setError(null)
    setApplying(key)
    try {
      const next = applyRecoveryMoves(period, categories, moves)
      await runMutation((useCases) => useCases.saveBudget(next.period, next.categories))
      setUseReserve(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The budget could not be updated.')
    } finally {
      setApplying(null)
    }
  }

  const canUseReserve = plan.reserveAvailable > 0 && plan.needs.length > 0 && (useReserve || plan.uncovered > 0)
  return (
    <section className="recovery-card" aria-labelledby="recovery-title">
      <Stack className="recovery-head" direction="vertical" gap={1}>
        <p className="eyebrow">FIX OVER BUDGET</p>
        <h2 id="recovery-title">{plan.needs.length > 0 ? `${formatIdr(plan.needs.reduce((sum, need) => sum + need.over, 0))} over in ${plan.needs.length} ${plan.needs.length === 1 ? 'category' : 'categories'}` : 'Spending has reached your reserve'}</h2>
        <p>{plan.needs.length > 0 ? 'Move room from categories you are not using. Your total budget stays the same.' : `Spending is ${formatIdr(plan.reserveBreach)} past the money outside your protected reserve.`}</p>
      </Stack>
      {plan.needs.length > 0 && <ul className="recovery-list">
        {plan.needs.map((need) => {
          const needMoves = plan.moves.filter((move) => move.to === need.category.id)
          return <li key={need.category.id}>
          <Stack className="recovery-need" direction="horizontal" align="center" gap={2}>
            <CategoryIcon icon={need.category.icon} color={need.category.color} />
            <strong>{need.category.name}</strong>
            <span className="money-danger">+{formatIdr(need.over)} over</span>
            {needMoves.length > 0 && <Button label={applying === need.category.id ? 'Applying…' : 'Fix this'} aria-label={`Fix ${need.category.name}`} variant="secondary" size="sm" type="button" isDisabled={saving} onClick={() => void apply(needMoves, need.category.id)} />}
          </Stack>
          <ul className="recovery-moves">
            {needMoves.map((move) => <li key={`${move.from}-${move.to}`}><Icon name="arrow" size={13} /><span>Move <strong>{formatIdr(move.amount)}</strong> from {sourceName(move, overview)}</span></li>)}
            {need.covered < need.over && <li className="recovery-gap"><Icon name="warning" size={13} /><span>{formatIdr(need.over - need.covered)} has no spare room to cover it</span></li>}
          </ul>
        </li>
        })}
      </ul>}
      {canUseReserve && <Switch label="Use protected reserve for the rest" description={`Up to ${formatIdr(plan.reserveAvailable)} available. Lowers your reserve.`} value={useReserve} onChange={setUseReserve} />}
      {plan.reserveBreach > 0 && plan.needs.length > 0 && <p className="recovery-note"><Icon name="warning" size={14} />Total spending is also {formatIdr(plan.reserveBreach)} into your reserve. <Link color="inherit" href="/budget">Raise your budget</Link> to restore it.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <Stack className="recovery-actions" direction="horizontal" align="center" gap={2}>
        {plan.moves.length > 0 && <Button label={applying === 'all' ? 'Applying…' : plan.needs.length > 1 ? (plan.uncovered > 0 ? 'Apply all (partial)' : 'Apply all') : plan.uncovered > 0 ? 'Apply partial fix' : 'Apply fix'} variant="primary" className="button button-primary" type="button" isDisabled={saving} onClick={() => void apply(plan.moves, 'all')} />}
        <Button label="Edit budget" variant="secondary" className="button button-outline" href="/budget" />
      </Stack>
    </section>
  )
}
