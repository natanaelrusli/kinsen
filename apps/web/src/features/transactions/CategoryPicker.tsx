import { useState } from 'react'
import { useController, type Control } from 'react-hook-form'
import type { Category } from '@kinsen/budget-domain'
import { Link } from '@astryxdesign/core/Link'
import { TextInput } from '@astryxdesign/core/TextInput'
import { CategoryIcon } from '../../shared/components/CategoryIcon'
import { Icon } from '../../shared/components/Icon'
import { NewExpenseCategory } from './NewExpenseCategory'
import type { TransactionFormValues } from './useTransactionForm'

type CategoryPickerProps = {
  control: Control<TransactionFormValues>
  categories: readonly Category[]
  /** Short "Rp X left" text per category id. */
  remaining: Record<string, string>
  onCreated: (category: Category) => void
  /** Closes the form when the user leaves to set up a budget. */
  onLeave: () => void
}

/** Searchable category chips. Native radios give arrow-key selection for free. */
export function CategoryPicker({ control, categories, remaining, onCreated, onLeave }: CategoryPickerProps) {
  const { field, fieldState } = useController({ control, name: 'categoryId' })
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const matches = categories.filter((category) => category.name.toLowerCase().includes(needle))
  const selected = categories.find((category) => category.id === field.value)

  function created(category: Category) {
    setQuery('')
    onCreated(category)
  }

  return (
    <fieldset className="expense-sheet-group category-picker">
      <legend>Category{selected && <span className="category-picker-selected"> · {selected.name}</span>}</legend>
      {categories.length === 0 ? (
        <>
          <Link href="/budget" onClick={onLeave} className="expense-sheet-empty">
            <span>No categories yet</span>
            <span className="expense-sheet-empty-action">Set up budget <Icon name="arrow" size={14} aria-hidden="true" /></span>
          </Link>
          <NewExpenseCategory onCreated={created} />
        </>
      ) : (
        <>
          <TextInput
            label="Search categories"
            isLabelHidden
            placeholder="Search categories"
            startIcon={<Icon name="search" size={16} aria-hidden="true" />}
            value={query}
            onChange={setQuery}
            hasClear
            autoComplete="off"
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              // Enter picks the top match instead of submitting the expense.
              event.preventDefault()
              if (needle && matches[0]) field.onChange(matches[0].id)
            }}
          />
          <div className="expense-sheet-chips" role="radiogroup" aria-label="Category">
            {matches.map((category) => (
              <label key={category.id} className="expense-sheet-chip category-chip">
                <input
                  type="radio"
                  className="sr-only"
                  name={field.name}
                  value={category.id}
                  checked={field.value === category.id}
                  onChange={() => field.onChange(category.id)}
                />
                <CategoryIcon icon={category.icon} color={category.color} size={14} />
                <span className="expense-sheet-chip-text">
                  <span className="category-chip-name">{category.name}</span>
                  {remaining[category.id] && <small className="expense-sheet-chip-remaining">{remaining[category.id]}</small>}
                </span>
                <Icon name="check" size={14} className="category-chip-check" aria-hidden="true" />
              </label>
            ))}
            <p className="category-picker-empty" role="status">{matches.length === 0 && `No category matches “${query.trim()}”.`}</p>
            <NewExpenseCategory onCreated={created} suggestedName={matches.length === 0 ? query.trim() : ''} triggerClassName="expense-sheet-chip expense-sheet-chip-add" />
          </div>
        </>
      )}
      {fieldState.error && <p className="field-error" role="alert">{fieldState.error.message}</p>}
    </fieldset>
  )
}
