import { Stack } from '@astryxdesign/core/Stack'
import { Icon } from '../../shared/components/Icon'
import type { AssetInsight } from './asset-insights'

export function AssetInsightsSection({ insights }: { insights: AssetInsight[] }) {
  if (insights.length === 0) return null
  return <section className="section-block asset-insights" aria-labelledby="asset-insights-title">
    <Stack direction="horizontal" className="section-heading">
      <Stack style={{ display: 'block' }}><p className="eyebrow">WHAT STANDS OUT</p><h2 id="asset-insights-title">Insights</h2></Stack>
    </Stack>
    <ul className="asset-insight-list">
      {insights.map((insight) => <li key={insight.id} className={`asset-insight is-${insight.tone}`}>
        <span className="asset-insight-mark" aria-hidden="true">{insight.tone === 'good' ? <Icon name="check" size={15} /> : insight.tone === 'watch' ? <Icon name="warning" size={15} /> : <span>i</span>}</span>
        <Stack direction="vertical" gap={0.5}><strong>{insight.title}</strong><span>{insight.detail}</span></Stack>
      </li>)}
    </ul>
  </section>
}
