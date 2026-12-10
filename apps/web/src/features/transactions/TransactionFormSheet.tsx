import { useRef, useState } from 'react'
import { Controller } from 'react-hook-form'
import { BottomSheet } from '@astryxdesign/core/BottomSheet'
import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Link } from '@astryxdesign/core/Link'
import type { DateOnly } from '@kinsen/budget-domain'
import { CategoryIcon } from '../../shared/components/CategoryIcon'
import { Icon } from '../../shared/components/Icon'
import { MobileDateField } from '../../shared/components/MobileDateField'
import { AstryxSelectField, AstryxTextField, CurrencyAmountField } from '../../shared/components/AstryxFields'
import { formatDate } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'
import { DefaultAccountToggle } from './DefaultAccountToggle'
import { NewExpenseCategory } from './NewExpenseCategory'
import { PasteNotification } from './PasteNotification'
import { useTransactionForm, type TransactionFormProps } from './useTransactionForm'

/**
 * Touch-first expense form: a bottom sheet the user can swipe down to dismiss (until
 * they have typed something, when swipes are blocked so entered data is never lost).
 * Big amount, tappable category chips and date shortcuts replace the dialog's selects.
 */
export function TransactionFormSheet(props: TransactionFormProps) {
  const { open, onClose } = props
  const {
    control, onSubmit, validationIssues, validationAttempt, submitError, saving, assetStatus, isDirty, period, today,
    categories, categoryRemaining, canMakeDefault, makeDefault, setMakeDefault, eligibleOccurrences, paidFromAssets, creditCards, title, submitLabel, isSubmitDisabled, linkedOccurrenceChanged, categoryCreated, applyNotification, initial,
  } = useTransactionForm(props)
  const [showMore, setShowMore] = useState(false)
  const errorRef = useRef<HTMLElement | null>(null)
  const issues = validationAttempt > 0 ? validationIssues : []
  const cannotSave = !period || categories.length === 0

  return (
    <BottomSheet
      isOpen={open}
      onOpenChange={(next) => { if (!next) onClose() }}
      label={title}
      height="hug"
      purpose={isDirty ? 'form' : 'info'}>
      <form className="expense-sheet" onSubmit={(event) => { event.preventDefault(); void onSubmit(event) }} noValidate>
        <header className="expense-sheet-header">
          <h2 className="expense-sheet-title">{title}</h2>
          <IconButton label="Close" variant="ghost" icon={<Icon name="close" size={20} />} onClick={onClose} isDisabled={saving} />
        </header>

        {!initial && period && <PasteNotification today={today as DateOnly} onParsed={applyNotification} triggerClassName="expense-sheet-paste" />}

        <CurrencyAmountField control={control} name="amount" label="Amount" prefix={<span aria-hidden="true">Rp</span>} className="field expense-sheet-amount" />
        <AstryxTextField control={control} name="description" label="Description" autoComplete="off" maxLength={100} className="field" />

        <Controller control={control} name="categoryId" render={({ field, fieldState }) => (
          <fieldset className="expense-sheet-group">
            <legend>Category</legend>
            {categories.length === 0 ? (
              <Link href="/budget" onClick={onClose} className="expense-sheet-empty">
                <span>No categories yet</span>
                <span className="expense-sheet-empty-action">Set up budget <Icon name="arrow" size={14} aria-hidden="true" /></span>
              </Link>
            ) : (
              <div className="expense-sheet-chips" role="radiogroup" aria-label="Category">
                {categories.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    role="radio"
                    aria-checked={field.value === category.id}
                    className="expense-sheet-chip"
                    onClick={() => field.onChange(category.id)}>
                    <CategoryIcon icon={category.icon} color={category.color} size={14} />
                    <span className="expense-sheet-chip-text">
                      {category.name}
                      {categoryRemaining[category.id] && <small className="expense-sheet-chip-remaining">{categoryRemaining[category.id]}</small>}
                    </span>
                  </button>
                ))}
                <NewExpenseCategory onCreated={categoryCreated} triggerClassName="expense-sheet-chip expense-sheet-chip-add" />
              </div>
            )}
            {categories.length === 0 && <NewExpenseCategory onCreated={categoryCreated} />}
            {fieldState.error && <p className="field-error" role="alert">{fieldState.error.message}</p>}
          </fieldset>
        )} />

        <MobileDateField control={control} name="date" label="Date" today={today as DateOnly | ''} min={period?.startDate} max={period?.endDate} />

        {(paidFromAssets.length > 0 || creditCards.length > 0) && (
          <AstryxSelectField
            control={control}
            name="paidFromAssetId"
            label="Paid from"
            isOptional
            options={[
              { value: '', label: 'Not linked to a tracked account' },
              ...creditCards.map((card) => ({ value: card.id, label: `${card.name} · credit card` })),
              ...paidFromAssets.map((asset) => ({ value: asset.id, label: `${asset.name} · ${asset.institution}` })),
            ]}
            className="field"
          />
        )}
        <DefaultAccountToggle visible={canMakeDefault} value={makeDefault} onChange={setMakeDefault} />
        {assetStatus === 'error' && <p className="field-error" role="alert">Tracked accounts could not be loaded. You can still save without a Paid from link.</p>}

        {eligibleOccurrences.length > 0 && (
          <>
            <Button
              label={showMore ? 'Hide bill link' : 'Link to a planned bill'}
              type="button"
              variant="ghost"
              className="expense-sheet-more"
              aria-expanded={showMore}
              onClick={() => setShowMore((value) => !value)}
            />
            {showMore && (
              <AstryxSelectField
                control={control}
                name="commitmentKey"
                label="Link to a commitment"
                isOptional
                placeholder="Not linked"
                options={[
                  { value: '', label: 'Not linked' },
                  ...eligibleOccurrences.map((occurrence) => ({
                    value: `${occurrence.plannedExpenseId}|${occurrence.dueDate}`,
                    label: `${occurrence.name} · ${formatDate(occurrence.dueDate, { day: 'numeric', month: 'short' })} · ${formatIdr(occurrence.outstandingAmount)} left`,
                  })),
                ]}
                onValueChange={linkedOccurrenceChanged}
                className="field"
              />
            )}
          </>
        )}

        {issues.length > 0 && (
          <section ref={errorRef} className="form-error" role="alert">
            <ul>{issues.map((issue) => <li key={issue.name}><strong>{issue.label}:</strong> {issue.message}</li>)}</ul>
          </section>
        )}
        {submitError && <p className="form-error" role="alert">{submitError}</p>}

        <footer className="expense-sheet-actions">
          <Button
            label={saving ? 'Saving…' : submitLabel}
            type="submit"
            variant="primary"
            className="button button-primary expense-sheet-save"
            isDisabled={saving || isSubmitDisabled || cannotSave}
            isLoading={saving}
          />
        </footer>
      </form>
    </BottomSheet>
  )
}
