import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Stack } from '@astryxdesign/core/Stack'
import { Heading, Text } from '@astryxdesign/core/Text'
import { useEffect, useMemo, useState } from 'react'
import { weeklyPace, type BudgetSnapshot, type DateOnly, type PaceStatus } from '@kinsen/budget-domain'
import { formatDate } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'
import { Icon } from '../../shared/components/Icon'
import { useSettingsStore } from '../../shared/state/settings-store'

const statusLabel: Record<PaceStatus, string> = {
  on_pace: 'within your number',
  off_pace: 'above your number',
  unknown: 'nothing logged',
  today: 'today, still in progress',
  outside: 'before this budget period',
}

const zones = [
  { min: 75, max: 100, label: 'Strong', tone: 'strong' },
  { min: 40, max: 75, label: 'Steady', tone: 'steady' },
  { min: 0, max: 40, label: 'Building', tone: 'building' },
] as const
const zoneFor = (health: number) => zones.find((zone) => health >= zone.min)!
const ARC = 'M 12 62 A 48 48 0 0 1 108 62'

/** Half-circle health meter with three labelled zones. The arc fills and the needle swings from empty on first render. */
function HealthGauge({ health }: { health: number | null }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(health ?? 0))
    return () => cancelAnimationFrame(frame)
  }, [health])
  const zone = health === null ? null : zoneFor(health)
  const label = health === null ? 'Spending health: not enough days logged yet' : `Spending health ${health} out of 100, ${zone!.label}`
  return (
    <Stack align="center" gap={1} className={`health-gauge${zone ? ` is-${zone.tone}` : ''}`}>
      <svg viewBox="0 0 120 72" role="img" aria-label={label} className="health-gauge-svg">
        {zones.slice().reverse().map((item) => (
          <path key={item.tone} d={ARC} pathLength={100} className={`health-gauge-zone zone-${item.tone}`}
            style={{ strokeDasharray: `${item.max - item.min - 1.5} 100`, strokeDashoffset: -(item.min + 0.75) }} />
        ))}
        <path d={ARC} pathLength={100} className="health-gauge-fill" style={{ strokeDasharray: `${shown} 100` }} />
        <g className="health-gauge-needle" style={{ transform: `rotate(${shown * 1.8 - 90}deg)` }}>
          <path d="M 60 62 L 60 24" className="health-gauge-stem" />
          <circle cx="60" cy="62" r="4.5" className="health-gauge-hub" />
        </g>
      </svg>
      <span className="health-gauge-value" aria-hidden="true">{health === null ? '–' : health}</span>
      <Text type="label">{zone ? zone.label.toUpperCase() : 'SPENDING HEALTH'}</Text>
    </Stack>
  )
}

/** A flame that grows with the run. Outlined and still when there is no streak yet. */
function StreakFlame({ streak }: { streak: number }) {
  const level = streak >= 14 ? 3 : streak >= 7 ? 2 : streak >= 1 ? 1 : 0
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`streak-flame level-${level}`}>
      <path d="M12 2c.8 3.6 5.5 5.6 5.5 11a5.5 5.5 0 0 1-11 0c0-2 1-3.4 2.2-4.4.1 1.8.9 2.8 2 3C10.3 8.6 10.8 5 12 2z" />
    </svg>
  )
}

/** A gentle weekly view of how many days stayed within the daily number. Never shows a lost streak. */
export function WeeklyPaceCard({ snapshot, today }: { snapshot: BudgetSnapshot; today: DateOnly }) {
  const enabled = useSettingsStore((state) => state.weeklyPace)
  const essentialCategoryIds = useSettingsStore((state) => state.essentialCategoryIds)
  const noSpendDays = useSettingsStore((state) => state.noSpendDays)
  const markNoSpendDay = useSettingsStore((state) => state.markNoSpendDay)
  const pace = useMemo(() => (enabled ? weeklyPace(snapshot, today, { essentialCategoryIds, noSpendDays }) : null), [enabled, snapshot, today, essentialCategoryIds, noSpendDays])
  if (!pace) return null

  const todayDay = pace.days.at(-1)!
  const todayLogged = snapshot.transactions.some((item) => item.date === today) || noSpendDays.includes(today)
  const headline = pace.streak > 0 ? `${pace.streak}-day streak` : 'Start your streak today'
  const weekLine = pace.countedDays === 0
    ? 'Log your spending to see your week'
    : `${pace.onPaceCount} of ${pace.countedDays} ${pace.countedDays === 1 ? 'day' : 'days'} within your daily number`

  return (
    <Card className="weekly-pace" aria-labelledby="weekly-pace-title">
      <Stack gap={3}>
        <Stack direction="horizontal" justify="between" align="center" gap={3}>
          <Stack direction="horizontal" align="center" gap={3}>
            <StreakFlame streak={pace.streak} />
            <Stack gap={1}>
              <Text type="label">STREAK</Text>
              <Heading level={2} id="weekly-pace-title">{headline}</Heading>
              <Text type="supporting">{weekLine}{pace.bestStreak > pace.streak ? ` · Best ${pace.bestStreak}` : ''}</Text>
            </Stack>
          </Stack>
          <HealthGauge health={pace.health} />
        </Stack>
        {pace.keptPlan && <span className="weekly-pace-badge"><Icon name="check" size={14} />Kept the plan</span>}
        <Stack as="ol" direction="horizontal" gap={2} className="weekly-pace-days" aria-label="Last seven days">
          {pace.days.map((day) => (
            <li key={day.date} className={`weekly-pace-day is-${day.status.replace('_', '-')}`} title={`${formatDate(day.date, { weekday: 'short', day: 'numeric', month: 'short' })}: ${statusLabel[day.status]}${day.status === 'on_pace' || day.status === 'off_pace' ? ` · spent ${formatIdr(day.spent)} of ${formatIdr(day.target)}` : ''}`}>
              <span className="weekly-pace-dot" aria-hidden="true" />
              <span className="weekly-pace-name">{formatDate(day.date, { weekday: 'narrow' })}</span>
              <span className="sr-only">{formatDate(day.date, { weekday: 'long' })}: {statusLabel[day.status]}</span>
            </li>
          ))}
        </Stack>
        <Stack direction="horizontal" justify="between" align="center" gap={3} className="weekly-pace-foot">
          <Text type="supporting">
            {todayDay.status === 'today' ? `Today’s number: ${formatIdr(todayDay.target)}. ` : ''}
            Only everyday spending counts; bills and essentials never do. Days you haven’t logged stay blank.
          </Text>
          {!todayLogged && <Button label="Nothing spent today" variant="secondary" size="sm" type="button" onClick={() => markNoSpendDay(today)} />}
        </Stack>
      </Stack>
    </Card>
  )
}
