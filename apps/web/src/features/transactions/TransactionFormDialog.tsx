import type { DateOnly } from '@kinsen/budget-domain'
import { Grid } from '@astryxdesign/core/Grid'
import { Stack } from '@astryxdesign/core/Stack'
import { DialogForm } from '../../shared/components/DialogForm'
import { AstryxDateField, CurrencyAmountField, AstryxSelectField } from '../../shared/components/AstryxFields'
import { formatDate } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'
import { CategoryPicker } from './CategoryPicker'
import { DefaultAccountToggle } from './DefaultAccountToggle'
import { DescriptionField } from './DescriptionField'
import { PasteNotification } from './PasteNotification'
import { useTransactionForm, type TransactionFormProps } from './useTransactionForm'

/** Two columns: what was spent on the left, a searchable category list on the right. */
export function TransactionFormDialog(props: TransactionFormProps) {
  const { open, onClose } = props
  const {
    control, onSubmit, validationIssues, validationAttempt, submitError, saving, saved, assetStatus, initial, period,
    categories, categoryRemaining, canMakeDefault, makeDefault, setMakeDefault, eligibleOccurrences, paidFromAssets, creditCards, title, submitLabel, isSubmitDisabled, linkedOccurrenceChanged, categoryCreated, applyNotification, today,
  } = useTransactionForm(props)

  return (
    <DialogForm
      open={open}
      title={title}
      description="Actual spending updates your safe-to-spend amount right away."
      width="clamp(56rem, 62vw, 68rem)"
      maxHeight="90dvh"
      className="form-stack transaction-form"
      errorIssues={validationAttempt > 0 ? validationIssues : []}
      submitError={submitError}
      onClose={onClose}
      onSubmit={onSubmit}
      saving={saving}
      saved={saved}
      submitLabel={submitLabel}
      isSubmitDisabled={isSubmitDisabled}
    >
      <Grid columns={2} gap={6} className="transaction-form-columns">
        <Stack direction="vertical" gap={4}>
          <CurrencyAmountField control={control} name="amount" label="Amount" prefix={<span aria-hidden="true">Rp</span>} className="field dialog-form-amount-control" />
          <DescriptionField control={control} />
          <Grid columns={2} gap={3} className="transaction-form-pair">
            <AstryxDateField control={control} name="date" label="Date" min={period?.startDate} max={period?.endDate} className="field" />
            <AstryxSelectField
              control={control}
              name="paidFromAssetId"
              label="Paid from"
              isOptional
              options={[
                { value: '', label: 'No account' },
                ...creditCards.map((card) => ({ value: card.id, label: `${card.name} · credit card${card.archivedAt ? ' (archived)' : ''}` })),
                ...paidFromAssets.map((asset) => ({ value: asset.id, label: `${asset.name} · ${asset.institution}${asset.archivedAt ? ' (archived)' : ''}` })),
              ]}
              className="field"
            />
          </Grid>
          <DefaultAccountToggle visible={canMakeDefault} value={makeDefault} onChange={setMakeDefault} />
          {assetStatus === 'error' && <p className="field-error" role="alert">{initial ? 'Tracked accounts could not be loaded. Reopen after storage is available to preserve any existing Paid from link.' : 'Tracked accounts could not be loaded. You can still save this expense without a Paid from link.'}</p>}
          <AstryxSelectField
            control={control}
            name="commitmentKey"
            label="Link to a commitment"
            isOptional
            placeholder="Not linked"
            description="Linking an expense pays down that commitment; the expense is never counted twice."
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
          {!initial && period && <PasteNotification today={today as DateOnly} onParsed={applyNotification} triggerClassName="transaction-form-paste" />}
        </Stack>
        <CategoryPicker key={String(open)} control={control} categories={categories} remaining={categoryRemaining} onCreated={categoryCreated} onLeave={onClose} />
      </Grid>
    </DialogForm>
  )
}
