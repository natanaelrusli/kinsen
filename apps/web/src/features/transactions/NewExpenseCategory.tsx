import { useState } from 'react'
import type { Category } from '@kinsen/budget-domain'
import { Button } from '@astryxdesign/core/Button'
import { Stack } from '@astryxdesign/core/Stack'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Icon } from '../../shared/components/Icon'
import { newId } from '../../shared/format/id'
import { useBudgetStore } from '../../shared/state/budget-store'

const palette = ['#E9A23B', '#5D8AA8', '#9B7EBD', '#6C9A8B', '#D17B88', '#D6A756', '#547C66']

type NewExpenseCategoryProps = {
  /** Called with the saved category so the form can select it. */
  onCreated: (category: Category) => void
  /** Styles the closed-state button, e.g. to match a chip list. */
  triggerClassName?: string
}

/**
 * Inline "new category" control for the expense form. It deliberately is not a <form>
 * (it lives inside one) and creates an everyday flexible category with a zero allocation,
 * so the budget's totals still add up; it can be funded later from Budget settings.
 */
export function NewExpenseCategory({ onCreated, triggerClassName }: NewExpenseCategoryProps) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const runMutation = useBudgetStore((state) => state.runMutation)
  const snapshot = useBudgetStore((state) => state.snapshot)

  function close() { setOpen(false); setName(''); setError(null) }

  async function create() {
    const trimmed = name.trim()
    if (!trimmed) { setError('Name this category.'); return }
    if (snapshot?.categories.some((item) => item.name.toLowerCase() === trimmed.toLowerCase())) { setError('A category with this name already exists.'); return }
    const category: Category = {
      id: newId('category'),
      name: trimmed,
      mode: 'PERIOD',
      bucket: 'FLEXIBLE',
      allocation: 0,
      color: palette[(snapshot?.categories.length ?? 0) % palette.length] ?? '#6C9A8B',
    }
    setBusy(true)
    setError(null)
    try {
      await runMutation((useCases) => useCases.addCategory(category))
      close()
      onCreated(category)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The category could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  if (!snapshot?.period) return null
  if (!open) return <Button label="New category" type="button" variant="ghost" size="sm" className={triggerClassName} icon={<Icon name="plus" size={16} />} onClick={() => setOpen(true)} />

  return (
    <Stack as="section" aria-label="New category" direction="vertical" gap={2} className="new-expense-category">
      <TextInput label="Category name" value={name} onChange={(value) => { setName(value.slice(0, 40)); setError(null) }} onEnter={() => void create()} hasAutoFocus autoComplete="off" status={error ? { type: 'error', message: error } : undefined} statusVariant="detached" />
      <Stack direction="horizontal" gap={2} justify="end">
        <Button label="Cancel" type="button" variant="ghost" size="sm" onClick={close} isDisabled={busy} />
        <Button label="Add category" type="button" variant="secondary" size="sm" onClick={() => void create()} isDisabled={busy} isLoading={busy} />
      </Stack>
    </Stack>
  )
}
