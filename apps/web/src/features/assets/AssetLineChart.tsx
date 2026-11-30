import { useId, useMemo } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Text } from '@astryxdesign/core/Text'
import type { DateOnly } from '@kinsen/budget-domain'
import { parseDateOnly } from '@kinsen/budget-domain/date-only'
import { formatDate } from '../../shared/format/date'
import { formatCompactIdr, formatIdr } from '../../shared/format/money'
import { stripRupiah } from './chart-theme'

const CHART_HEIGHT = 240
const CHART_MARGIN = { top: 12, right: 16, bottom: 0, left: 0 }

function localCalendarDay(date: DateOnly): number {
  const { year, month, day } = parseDateOnly(date)
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000)
}

function dayToDate(day: number): DateOnly {
  const date = new Date(day * 86_400_000)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

type ChartPoint = { day: number; date: DateOnly; value: number }

function ChartTooltip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: ChartPoint }> }) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null
  return <div className="asset-chart-tooltip"><span>{formatDate(point.date, { day: 'numeric', month: 'short', year: 'numeric' })}</span><strong>{formatIdr(point.value)}</strong></div>
}

export function AssetLineChart({ points, description = 'Asset value history' }: { points: Array<{ date: DateOnly; value: number }>; description?: string }) {
  const titleId = useId()
  const descriptionId = useId()
  const gradientId = useId()
  const model = useMemo(() => {
    if (!points.length) return null
    const data: ChartPoint[] = points.map((point) => ({ day: localCalendarDay(point.date), date: point.date, value: point.value }))
    const values = data.map((point) => point.value)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const pad = (max - min) * 0.18 || Math.abs(max) * 0.05 || 1
    const first = data[0]!.day
    const last = data[data.length - 1]!.day
    const xDomain: [number, number] = first === last ? [first - 1, last + 1] : [first, last]
    const count = Math.min(5, new Set(data.map((point) => point.day)).size)
    const ticks = count <= 1 ? [first] : Array.from({ length: count }, (_, index) => Math.round(first + (last - first) * index / (count - 1)))
    return { data, min, max, xDomain, ticks, yDomain: [Math.max(0, min - pad), max + pad] as [number, number] }
  }, [points])
  if (!model) return <Text className="asset-chart-empty">Add an opening balance or valuation to build a history chart.</Text>
  const first = points[0]!
  const last = points[points.length - 1]!
  const sparse = points.length <= 2
  return <figure className="asset-chart">
    <div className="asset-chart-frame" role="img" aria-labelledby={titleId} aria-describedby={descriptionId}>
      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
        <AreaChart data={model.data} margin={CHART_MARGIN}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-text-accent)" stopOpacity={0.24} />
              <stop offset="100%" stopColor="var(--color-text-accent)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="4 5" />
          <XAxis dataKey="day" type="number" domain={model.xDomain} ticks={model.ticks} tickFormatter={(day: number) => formatDate(dayToDate(day), { day: 'numeric', month: 'short' })} tickMargin={8} tickLine={false} axisLine={{ stroke: 'var(--color-border)' }} tick={{ className: 'asset-chart-tick' }} />
          <YAxis domain={model.yDomain} tickCount={4} width={52} tickMargin={6} tickLine={false} axisLine={false} tickFormatter={(value: number) => stripRupiah(formatCompactIdr(value))} tick={{ className: 'asset-chart-tick' }} />
          <Tooltip content={<ChartTooltip />} cursor={{ stroke: 'var(--color-border)', strokeWidth: 1 }} />
          <Area type="monotone" dataKey="value" stroke="var(--color-text-accent)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill={`url(#${gradientId})`} isAnimationActive={false} dot={sparse ? { r: 4, fill: 'var(--color-background)', stroke: 'var(--color-text-accent)', strokeWidth: 2 } : false} activeDot={{ r: 5, fill: 'var(--color-text-accent)', stroke: 'var(--color-background)', strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
    <span id={titleId} className="sr-only">{`${description}, ${formatDate(first.date)} to ${formatDate(last.date)}`}</span>
    <p id={descriptionId} className="sr-only" aria-live="polite" aria-atomic="true">
      {`${description} ranges from ${formatIdr(model.min)} to ${formatIdr(model.max)}. It starts at ${formatIdr(first.value)} on ${formatDate(first.date, { day: 'numeric', month: 'long', year: 'numeric' })} and ends at ${formatIdr(last.value)} on ${formatDate(last.date, { day: 'numeric', month: 'long', year: 'numeric' })}.`}
    </p>
    <details className="asset-chart-data">
      <summary>View all {points.length} dated values</summary>
      <table>
        <caption className="sr-only">{description} dated values</caption>
        <thead>
          <tr><th scope="col">Date</th><th scope="col">Value</th></tr>
        </thead>
        <tbody>
          {points.map((point, index) => (
            <tr key={`${point.date}-${index}`}>
              <th scope="row">{formatDate(point.date, { day: 'numeric', month: 'long', year: 'numeric' })}</th>
              <td>{formatIdr(point.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  </figure>
}
