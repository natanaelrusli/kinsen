import { useRef, useState } from 'react'
import { BottomSheet } from '@astryxdesign/core/BottomSheet'
import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import type { DateOnly } from '@kinsen/budget-domain'
import { SaveButton } from '../../shared/components/DialogForm'
import { Icon } from '../../shared/components/Icon'
import { MobileDateField } from '../../shared/components/MobileDateField'
import { AstryxSelectField, CurrencyAmountField } from '../../shared/components/AstryxFields'
import { formatDate } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'
import { CategoryPicker } from './CategoryPicker'
import { DefaultAccountToggle } from './DefaultAccountToggle'
import { DescriptionField } from './DescriptionField'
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
    control, onSubmit, validationIssues, validationAttempt, submitError, saving, saved, assetStatus, isDirty, period, today,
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
      <form className="expense-sheet" aria-busy={saving || saved} onSubmit={(event) => { event.preventDefault(); void onSubmit(event) }} noValidate>
        <header className="expense-sheet-header">
          <h2 className="expense-sheet-title">{title}</h2>
          <IconButton label="Close" variant="ghost" icon={<Icon name="close" size={20} />} onClick={onClose} isDisabled={saving} />
        </header>

        {!initial && period && <PasteNotification today={today as DateOnly} onParsed={applyNotification} triggerClassName="expense-sheet-paste" />}

        <CurrencyAmountField control={control} name="amount" label="Amount" prefix={<span aria-hidden="true">Rp</span>} className="field expense-sheet-amount" />
        <DescriptionField control={control} />

        <CategoryPicker key={String(open)} control={control} categories={categories} remaining={categoryRemaining} onCreated={categoryCreated} onLeave={onClose} />

        <MobileDateField control={control} name="date" label="Date" today={today as DateOnly | ''} min={period?.startDate} max={period?.endDate} />

        {(paidFromAssets.length > 0 || creditCards.length > 0) && (
          <AstryxSelectField
            control={control}
            name="paidFromAssetId"
            label="Paid from"
            isOptional
            options={[
              { value: '', label: 'No account' },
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
          <SaveButton label={submitLabel} saving={saving} saved={saved} isDisabled={isSubmitDisabled || cannotSave} className="expense-sheet-save" />
        </footer>
      </form>
    </BottomSheet>
  )
}
