import { useEffect, useLayoutEffect, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, type FieldPath } from 'react-hook-form'
import { z } from 'zod'
import type { PlannedExpense } from '@kinsen/budget-domain'
import { parseDateOnly } from '@kinsen/budget-domain/date-only'
import { newId } from '../../shared/format/id'
import { NewRecurringType } from './NewRecurringType'
import { FormWizardDialog } from '../../shared/components/FormWizard'
import { Stack } from '@astryxdesign/core/Stack'
import { CurrencyAmountField, AstryxDateField, AstryxSelectField, AstryxTextField } from '../../shared/components/AstryxFields'
import { useBudgetStore } from '../../shared/state/budget-store'

const plannedExpenseSchema = z.object({
  name: z.string().trim().min(1, 'Name this commitment.').max(80, 'Keep the name under 80 characters.'),
  amount: z.number().int('Use whole rupiah only.').safe('Amount is too large.').positive('Amount must be greater than zero.'),
  categoryId: z.string().min(1, 'Choose a category.'),
  dueDate: z.string().refine((value) => {
    try { parseDateOnly(value); return true } catch { return false }
  }, 'Enter a valid calendar date.'),
  cadence: z.enum(['ONCE', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']),
  endDate: z.string().optional(),
})

type PlannedExpenseFormValues = z.infer<typeof plannedExpenseSchema>

type PlannedExpenseFormProps = {
  open: boolean
  initial?: PlannedExpense | null
  onClose: () => void
}

export function PlannedExpenseForm({ open, initial = null, onClose }: PlannedExpenseFormProps) {
  const snapshot = useBudgetStore((state) => state.snapshot)
  const runMutation = useBudgetStore((state) => state.runMutation)
  const saving = useBudgetStore((state) => state.saving)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const period = snapshot?.period
  const eligibleCategories = (snapshot?.categories ?? []).filter((category) => category.mode !== 'DAILY').sort((left, right) => Number(right.mode === 'SCHEDULED') - Number(left.mode === 'SCHEDULED'))
  const initialCategoryMode = eligibleCategories.find((category) => category.id === initial?.categoryId)?.mode
  const defaultValues: PlannedExpenseFormValues = {
    name: initial?.name ?? '',
    amount: initial?.amount ?? 0,
    categoryId: initial?.categoryId ?? eligibleCategories[0]?.id ?? '',
    dueDate: initial?.dueDate ?? period?.startDate ?? '',
    cadence: initial?.cadence && initialCategoryMode === 'PERIOD' ? 'ONCE' : initial?.cadence ?? 'ONCE',
    endDate: initial?.endDate ?? period?.endDate ?? '',
  }
  const { control, handleSubmit, watch, trigger, setValue, reset } = useForm<PlannedExpenseFormValues>({
    resolver: zodResolver(plannedExpenseSchema),
    defaultValues,
  })
  // The form stays mounted while closed, so defaultValues only apply on first mount.
  // Re-seed the fields each time the dialog opens or switches to a different commitment.
  useEffect(() => {
    if (!open) return
    reset(defaultValues)
    setSubmitError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial])
  const cadence = watch('cadence')
  const categoryId = watch('categoryId')
  const categoryMode = eligibleCategories.find((category) => category.id === categoryId)?.mode
  const recurringAllowed = categoryMode === 'SCHEDULED' || (categoryMode === undefined && cadence !== 'ONCE')

  useLayoutEffect(() => {
    if (categoryMode === 'PERIOD' && cadence !== 'ONCE') setValue('cadence', 'ONCE', { shouldValidate: true })
  }, [cadence, categoryMode, setValue])

  const onSubmit = handleSubmit(async (values) => {
    const expense: PlannedExpense = {
      id: initial?.id ?? newId('commitment'),
      name: values.name.trim(),
      amount: values.amount,
      categoryId: values.categoryId,
      dueDate: values.dueDate,
      cadence: values.cadence === 'ONCE' ? null : values.cadence,
      ...(values.cadence !== 'ONCE' && values.endDate ? { endDate: values.endDate } : {}),
    }
    try {
      await runMutation((useCases) => useCases.savePlannedExpense(expense))
      onClose()
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Commitment could not be saved.')
    }
  })

  return (
    <FormWizardDialog open={open} title={initial ? 'Edit commitment' : 'Plan a commitment'} description="Keep future bills and irregular expenses visible before they are due." onClose={onClose}
      steps={[
        {
          label: 'Details',
          fields: ['name', 'amount', 'categoryId'],
          content: <>
            <AstryxTextField control={control} name="name" label="Name" autoComplete="off" maxLength={80} className="field" />
            <Stack direction="vertical" gap={3}>
              <CurrencyAmountField control={control} name="amount" label="Amount" prefix={<span>Rp</span>} className="field" />
              <AstryxSelectField
                control={control}
                name="categoryId"
                label="Category"
                placeholder="Choose category"
                options={eligibleCategories.map((category) => ({ value: category.id, label: `${category.name}${category.mode === 'SCHEDULED' ? ' · scheduled' : ''}` }))}
                onValueChange={(value) => {
                  if (eligibleCategories.find((category) => category.id === value)?.mode !== 'SCHEDULED') {
                    setValue('cadence', 'ONCE', { shouldValidate: true })
                  }
                }}
                className="field"
              />
              <NewRecurringType
                existingNames={(snapshot?.categories ?? []).map((category) => category.name)}
                onCreated={(category) => {
                  setValue('categoryId', category.id, { shouldValidate: true })
                  setValue('cadence', category.defaultCadence ?? 'MONTHLY', { shouldValidate: true })
                }}
              />
            </Stack>
          </>,
        },
        {
          label: 'Schedule',
          fields: ['dueDate', 'cadence', 'endDate'],
          content: <>
            <Stack direction="vertical" gap={3}>
              <AstryxDateField control={control} name="dueDate" label="Due date" min={period?.startDate} max={period?.endDate} className="field" />
              <AstryxSelectField
                control={control}
                name="cadence"
                label="Repeats"
                options={[
                  { value: 'ONCE', label: 'Does not repeat' },
                  ...(recurringAllowed ? [
                    { value: 'WEEKLY', label: 'Weekly' },
                    { value: 'MONTHLY', label: 'Monthly' },
                    { value: 'QUARTERLY', label: 'Quarterly' },
                    { value: 'YEARLY', label: 'Yearly' },
                  ] : []),
                ]}
                className="field"
              />
            </Stack>
            {cadence !== 'ONCE' && <AstryxDateField
              control={control}
              name="endDate"
              label="Repeat until"
              isOptional
              min={watch('dueDate') || period?.startDate}
              max={period?.endDate}
              description="Recurring commitments need a scheduled category. Monthly dates that do not exist fall on the last day of that month."
              className="field"
            />}
            {submitError && <p className="form-error" role="alert">{submitError}</p>}
          </>,
        },
      ]}
      validateStep={(_, fields) => trigger(fields as FieldPath<PlannedExpenseFormValues>[])}
      onSubmit={onSubmit}
      submitLabel="Save commitment"
      isSaving={saving}
    />
  )
}
