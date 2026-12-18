import { Stack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import type { DateOnly } from '@kinsen/budget-domain'
import { formatDate } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'

type CreditCardFaceProps = {
  name: string
  institution: string
  /** Amount currently owed on the card. */
  balance: number
  /** Next statement and due dates; null for cards without a bill date. */
  billing: { statementDate: DateOnly; dueDate: DateOnly } | null
}

const shortDate = (date: DateOnly) => formatDate(date, { day: 'numeric', month: 'short' })

/** The card drawn as a physical credit card: chip, issuer, name and what is owed. */
export function CreditCardFace({ name, institution, balance, billing }: CreditCardFaceProps) {
  return <Stack className="credit-card-face" role="group" aria-label={`${name} credit card, ${formatIdr(balance)} owed`}>
    <Stack direction="horizontal" justify="between" align="center" className="credit-card-top">
      <Text className="credit-card-issuer">{institution}</Text>
      <Text className="credit-card-kind">Credit</Text>
    </Stack>
    <Stack direction="horizontal" align="center" gap={3} className="credit-card-middle">
      <Stack as="span" className="credit-card-chip" aria-hidden="true" />
      <Stack as="span" className="credit-card-contactless" aria-hidden="true" />
    </Stack>
    <Stack className="credit-card-owed">
      <Text className="credit-card-label">Owed</Text>
      <Text className="credit-card-balance">{formatIdr(balance)}</Text>
    </Stack>
    <Stack direction="horizontal" justify="between" align="end" gap={3} className="credit-card-bottom">
      <Text className="credit-card-name">{name}</Text>
      {billing && <Stack direction="horizontal" gap={4} className="credit-card-dates">
        <Stack><Text className="credit-card-label">Statement</Text><Text className="credit-card-date">{shortDate(billing.statementDate)}</Text></Stack>
        <Stack><Text className="credit-card-label">Due</Text><Text className="credit-card-date">{shortDate(billing.dueDate)}</Text></Stack>
      </Stack>}
    </Stack>
  </Stack>
}
