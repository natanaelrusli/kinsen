import { useState } from 'react'
import { nextCategoryColor } from '../../shared/categoryColors'
import type { Category } from '@kinsen/budget-domain'
import { Button } from '@astryxdesign/core/Button'
import { Stack } from '@astryxdesign/core/Stack'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Icon } from '../../shared/components/Icon'
import { newId } from '../../shared/format/id'
import { useBudgetStore } from '../../shared/state/budget-store'


type NewExpenseCategoryProps = {
  /** Called with the saved category so the form can select it. */
  onCreated: (category: Category) => void
  /** Styles the closed-state button, e.g. to match a chip list. */
  triggerClassName?: string
  /** Name to start from, e.g. a category search that found nothing. */
  suggestedName?: string
}

/**
 * Inline "new category" control for the expense form. It deliberately is not a <form>
 * (it lives inside one) and creates an everyday flexible category with a zero allocation,
 * so the budget's totals still add up; it can be funded later from Budget settings.
 */
export function NewExpenseCategory({ onCreated, triggerClassName, suggestedName = '' }: NewExpenseCategoryProps) {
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
      color: nextCategoryColor(snapshot?.categories.length ?? 0),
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
  if (!open) return <Button label={suggestedName ? `Create “${suggestedName}”` : 'New category'} type="button" variant="ghost" size="sm" className={triggerClassName} icon={<Icon name="plus" size={16} />} onClick={() => { setName(suggestedName.slice(0, 40)); setOpen(true) }} />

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
