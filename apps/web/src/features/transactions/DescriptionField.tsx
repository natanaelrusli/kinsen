import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { useController, type Control } from 'react-hook-form'
import type { Transaction } from '@kinsen/budget-domain'
import { TextInput } from '@astryxdesign/core/TextInput'
import { usePopover } from '@astryxdesign/core/Popover'
import { useBudgetStore } from '../../shared/state/budget-store'
import type { TransactionFormValues } from './useTransactionForm'

const MAX_LENGTH = 100
const MAX_SUGGESTIONS = 6

/** Past descriptions containing the query: prefix matches first, then most recent, without case-only duplicates. */
export function suggestDescriptions(transactions: readonly Transaction[], query: string): string[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const unique = new Map<string, string>()
  for (const { description } of [...transactions].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? 0) - (a.createdAt ?? 0))) {
    const key = description.trim().toLowerCase()
    if (key !== needle && key.includes(needle) && !unique.has(key)) unique.set(key, description.trim())
  }
  return [...unique]
    .sort(([a], [b]) => Number(b.startsWith(needle)) - Number(a.startsWith(needle)))
    .slice(0, MAX_SUGGESTIONS)
    .map(([, description]) => description)
}

/** Free-text description that offers earlier descriptions. Astryx Typeahead only selects existing items, so it cannot hold new text. */
export function DescriptionField({ control }: { control: Control<TransactionFormValues> }) {
  const { field, fieldState } = useController({ control, name: 'description' })
  const transactions = useBudgetStore((state) => state.snapshot?.transactions)
  const suggestions = useMemo(() => suggestDescriptions(transactions ?? [], field.value), [transactions, field.value])
  const [activeIndex, setActiveIndex] = useState(-1)
  const listId = useId()
  const popover = usePopover({ role: 'none', hasAutoFocus: false, hasCloseButton: false })
  const isOpen = popover.isOpen && suggestions.length > 0

  function change(value: string) {
    const next = value.slice(0, MAX_LENGTH)
    field.onChange(next)
    setActiveIndex(-1)
    if (suggestDescriptions(transactions ?? [], next).length > 0) popover.show()
    else popover.hide()
  }

  function pick(description: string) {
    field.onChange(description)
    setActiveIndex(-1)
    popover.hide()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length > 0) {
      event.preventDefault()
      if (!isOpen) popover.show()
      const step = event.key === 'ArrowDown' ? 1 : -1
      // -1 is "nothing highlighted": what was typed stays, and Enter submits as usual.
      setActiveIndex((index) => (index + 1 + step + suggestions.length + 1) % (suggestions.length + 1) - 1)
    } else if (event.key === 'Enter' && isOpen && suggestions[activeIndex]) {
      event.preventDefault()
      pick(suggestions[activeIndex])
    } else if (event.key === 'Escape' && isOpen) {
      // Close only the list; the dialog around it must stay open.
      event.preventDefault()
      event.stopPropagation()
      popover.hide()
    } else if (event.key === 'Tab' || event.key === 'Enter') {
      popover.hide()
    }
  }

  return (
    <>
      <TextInput
        label="Description"
        value={field.value}
        onChange={change}
        onKeyDown={handleKeyDown}
        onBlur={() => { popover.hide(); field.onBlur() }}
        ref={(element) => {
          field.ref(element)
          popover.triggerRef(element?.closest<HTMLElement>('.astryx-text-input') ?? element)
        }}
        htmlName={field.name}
        autoComplete="off"
        placeholder="What was it for?"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-activedescendant={isOpen && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        status={fieldState.error?.message ? { type: 'error', message: fieldState.error.message } : undefined}
        statusVariant="detached"
        className="field"
      />
      {popover.render(
        <ul id={listId} role="listbox" aria-label="Suggestions" className="description-suggestions">
          {suggestions.map((description, index) => (
            <li
              key={description}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              // Keeps focus (and the phone keyboard) on the input while tapping a suggestion.
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => pick(description)}>
              {description}
            </li>
          ))}
        </ul>,
        { placement: 'below', alignment: 'start', className: 'description-suggestions-layer' },
      )}
    </>
  )
}
