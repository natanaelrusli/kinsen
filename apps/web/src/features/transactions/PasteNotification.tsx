import { useState } from 'react'
import { parseBankNotification, type DateOnly } from '@kinsen/budget-domain'
import { Button } from '@astryxdesign/core/Button'
import { Stack } from '@astryxdesign/core/Stack'
import { TextArea } from '@astryxdesign/core/TextArea'
import { formatDate } from '../../shared/format/date'

export type ParsedNotification = ReturnType<typeof parseBankNotification>

type PasteNotificationProps = {
  today: DateOnly
  /** Called with whatever could be read; the form is only prefilled, never saved. */
  onParsed: (result: ParsedNotification) => { dateIgnored: DateOnly | null } | void
  /** Styles the closed-state button. */
  triggerClassName?: string
}

/**
 * Inline "paste a bank notification" control. Not a <form> (it lives inside one), so Enter in the
 * textarea only adds a new line. It prefills the expense form; the user reviews and saves.
 */
export function PasteNotification({ today, onParsed, triggerClassName }: PasteNotificationProps) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  function close() { setOpen(false); setText(''); setError(null) }

  function fill() {
    const result = parseBankNotification(text, today)
    if (result.amount === null && result.date === null && result.description === null) {
      setError("We couldn't find an amount, date or merchant in that text. Fill the form by hand.")
      return
    }
    const outcome = onParsed(result)
    close()
    if (outcome?.dateIgnored) setNote(`Date ${formatDate(outcome.dateIgnored, { day: 'numeric', month: 'short', year: 'numeric' })} is outside this budget period, so the date was left as is.`)
  }

  if (!open) return (
    <>
      <Button label="Paste bank notification" type="button" variant="ghost" size="sm" className={triggerClassName} onClick={() => { setNote(null); setOpen(true) }} />
      {note && <p role="status" className="paste-notification-note">{note}</p>}
    </>
  )

  return (
    <Stack as="section" aria-label="Paste bank notification" direction="vertical" gap={2} className="new-expense-category">
      <TextArea label="Notification text" value={text} onChange={(value) => { setText(value); setError(null) }} rows={4} maxLength={5000} hasAutoFocus hasSpellCheck={false} status={error ? { type: 'error', message: error } : undefined} statusVariant="detached" />
      <Stack direction="horizontal" gap={2} justify="end">
        <Button label="Cancel" type="button" variant="ghost" size="sm" onClick={close} />
        <Button label="Fill form" type="button" variant="secondary" size="sm" onClick={fill} isDisabled={!text.trim()} />
      </Stack>
    </Stack>
  )
}
