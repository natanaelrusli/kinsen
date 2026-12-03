import { Card } from '@astryxdesign/core/Card'
import { Link } from '@astryxdesign/core/Link'
import { Stack } from '@astryxdesign/core/Stack'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Heading, Text } from '@astryxdesign/core/Text'
import type { AttentionLevel } from '@kinsen/budget-domain'
import { useAttentionItems } from '../reminders/useAttentionItems'

const maxRows = 5
const levelDot: Record<AttentionLevel, { variant: 'error' | 'warning' | 'accent'; label: string }> = {
  urgent: { variant: 'error', label: 'Urgent' },
  soon: { variant: 'warning', label: 'Coming up' },
  info: { variant: 'accent', label: 'Reminder' },
}

/** Bills, renewals and PLN token reminders that need a look today. Renders nothing when all is calm. */
export function NeedsAttentionCard() {
  const items = useAttentionItems()
  if (items.length === 0) return null
  const shown = items.slice(0, maxRows)
  const more = items.length - shown.length

  return (
    <Card className="needs-attention" aria-labelledby="needs-attention-title">
      <Stack gap={2}>
        <Stack gap={1}>
          <Text type="label">NEEDS ATTENTION</Text>
          <Heading level={2} id="needs-attention-title">{items.length === 1 ? '1 thing to look at' : `${items.length} things to look at`}</Heading>
        </Stack>
        <Stack as="ul" gap={0} className="needs-attention-list">
          {shown.map((item) => {
            const dot = levelDot[item.level]
            return (
              <li key={item.id}>
                <Link href={item.href} color="inherit" className="needs-attention-row">
                  <Stack direction="horizontal" align="center" gap={3}>
                    <StatusDot variant={dot.variant} label={dot.label} />
                    <Stack gap={0}>
                      <Text weight="semibold">{item.title}</Text>
                      <Text type="supporting">{item.detail}</Text>
                    </Stack>
                  </Stack>
                </Link>
              </li>
            )
          })}
        </Stack>
        {more > 0 && <Text type="supporting">+{more} more</Text>}
      </Stack>
    </Card>
  )
}
