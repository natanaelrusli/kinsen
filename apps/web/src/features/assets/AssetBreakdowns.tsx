import { useMemo } from 'react'
import { Bar, BarChart, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Stack } from '@astryxdesign/core/Stack'
import type { AssetType, FinancialPosition } from '@kinsen/budget-domain'
import { assetTypeLabels } from '@kinsen/budget-domain'
import { formatCompactIdr, formatIdr } from '../../shared/format/money'
import { chartColor, stripRupiah } from './chart-theme'

type Entry = [label: string, amount: number]

function BreakdownHeading({ id, eyebrow, title }: { id: string; eyebrow: string; title: string }) {
  return <Stack direction="horizontal" className="section-heading">
    <Stack style={{ display: 'block' }}><p className="eyebrow">{eyebrow}</p><h2 id={id}>{title}</h2></Stack>
  </Stack>
}

function AmountTooltip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ name?: string; value?: number; payload?: { label?: string } }> }) {
  const item = payload?.[0]
  if (!active || !item) return null
  return <div className="asset-chart-tooltip"><span>{item.payload?.label ?? item.name}</span><strong>{formatIdr(Number(item.value) || 0)}</strong></div>
}

/** Share-of-total donut with an accessible legend that lists every value. */
function DonutBreakdown({ id, eyebrow, title, emptyMessage, entries }: { id: string; eyebrow: string; title: string; emptyMessage: string; entries: Entry[] }) {
  const rows = useMemo(() => entries.filter(([, amount]) => amount > 0).sort((left, right) => right[1] - left[1]), [entries])
  const total = rows.reduce((sum, [, amount]) => sum + amount, 0)
  const data = rows.map(([label, value]) => ({ label, value }))
  return <section className="section-block" aria-labelledby={id}>
    <BreakdownHeading id={id} eyebrow={eyebrow} title={title} />
    {rows.length === 0 ? <p className="asset-muted">{emptyMessage}</p> : <>
      <div className="asset-donut" aria-hidden="true">
        <ResponsiveContainer width="100%" height={172}>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="label" innerRadius={54} outerRadius={80} paddingAngle={rows.length > 1 ? 2 : 0} stroke="var(--color-background)" strokeWidth={2} isAnimationActive={false}>
              {data.map((item, index) => <Cell key={item.label} fill={chartColor(index)} />)}
            </Pie>
            <Tooltip content={<AmountTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <span className="asset-donut-center"><small>Total</small><strong>{stripRupiah(formatCompactIdr(total))}</strong></span>
      </div>
      <ul className="asset-legend">
        {rows.map(([label, amount], index) => <li key={label}>
          <i style={{ background: chartColor(index) }} aria-hidden="true" />
          <span>{label}</span>
          <small>{Math.round(amount / total * 100)}%</small>
          <strong>{formatIdr(amount)}</strong>
        </li>)}
      </ul>
    </>}
  </section>
}

function BarBreakdown({ id, eyebrow, title, emptyMessage, entries }: { id: string; eyebrow: string; title: string; emptyMessage: string; entries: Entry[] }) {
  const rows = useMemo(() => entries.filter(([, amount]) => amount > 0).sort((left, right) => right[1] - left[1]).slice(0, 8), [entries])
  const data = rows.map(([label, value]) => ({ label, value }))
  const summary = rows.map(([label, amount]) => `${label} ${formatIdr(amount)}`).join(', ')
  return <section className="section-block" aria-labelledby={id}>
    <BreakdownHeading id={id} eyebrow={eyebrow} title={title} />
    {rows.length === 0 ? <p className="asset-muted">{emptyMessage}</p> : <div className="asset-bars" role="img" aria-label={`${title}: ${summary}`}>
      <ResponsiveContainer width="100%" height={Math.max(120, rows.length * 44 + 8)}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 64, bottom: 0, left: 0 }} barCategoryGap={10}>
          <XAxis type="number" hide domain={[0, 'dataMax']} />
          <YAxis type="category" dataKey="label" width={104} tickLine={false} axisLine={false} tick={{ className: 'asset-chart-tick' }} />
          <Tooltip content={<AmountTooltip />} cursor={{ fill: 'var(--color-background-muted)' }} />
          <Bar dataKey="value" radius={[0, 6, 6, 0]} isAnimationActive={false}>
            {data.map((item, index) => <Cell key={item.label} fill={chartColor(index)} />)}
            <LabelList dataKey="value" position="right" formatter={(value: unknown) => stripRupiah(formatCompactIdr(Number(value) || 0))} className="asset-chart-tick" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>}
  </section>
}

export function AssetBreakdowns({ position }: { position: FinancialPosition }) {
  return <Stack className="asset-breakdown-grid">
    <DonutBreakdown
      id="asset-type-title"
      eyebrow="BY CLASS"
      title="Asset classes"
      emptyMessage="Add an asset to see the class breakdown."
      entries={Object.entries(position.byType).map(([type, amount]) => [assetTypeLabels[type as AssetType], amount])}
    />
    <DonutBreakdown
      id="asset-purpose-title"
      eyebrow="BY PURPOSE"
      title="Money pools"
      emptyMessage="Use purpose tags to separate daily cash, protected savings, and investments."
      entries={Object.entries(position.byPurpose).map(([purpose, amount]) => [purpose.replace('_', ' ').toLowerCase().replace(/^./, (letter) => letter.toUpperCase()), amount])}
    />
    <BarBreakdown
      id="asset-place-title"
      eyebrow="BY HOLDING PLACE"
      title="Where it is held"
      emptyMessage="Holding places will appear when assets are added."
      entries={Object.entries(position.byInstitution)}
    />
  </Stack>
}
