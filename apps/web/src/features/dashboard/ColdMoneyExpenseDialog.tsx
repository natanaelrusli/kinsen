import { useLayoutEffect, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, type FieldPath } from 'react-hook-form'
import { z } from 'zod'
import { Stack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { parseAmountToMinorUnits, spendFromReserve, type BudgetPeriod, type Category } from '@kinsen/budget-domain'
import { parseDateOnly } from '@kinsen/budget-domain/date-only'
import { AstryxDateField, AstryxTextField, CurrencyAmountField } from '../../shared/components/AstryxFields'
import { FormWizardDialog } from '../../shared/components/FormWizard'
import { localToday } from '../../shared/format/date'
import { newId } from '../../shared/format/id'
import { formatIdr } from '../../shared/format/money'
import { useBudgetStore } from '../../shared/state/budget-store'

const schema = z.object({
  description: z.string().trim().min(1, 'Add what this was for.').max(100),
  amount: z.string().min(1, 'Enter an amount.'),
  date: z.string().refine((value) => { try { parseDateOnly(value); return true } catch { return false } }, 'Enter a valid calendar date.'),
})
type Values = z.infer<typeof schema>

/** Records an expense paid straight from Cold money, without touching categories or Safe to spend. */
export function ColdMoneyExpenseDialog({ open, period, categories, onClose }: { open: boolean; period: BudgetPeriod; categories: Category[]; onClose: () => void }) {
  const runMutation = useBudgetStore((state) => state.runMutation)
  const saving = useBudgetStore((state) => state.saving)
  const { control, handleSubmit, reset, trigger } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { description: '', amount: '', date: localToday() } })
  const [error, setError] = useState<string | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    setError(null)
    reset({ description: '', amount: '', date: localToday() })
  }, [open, reset])
  const onSubmit = handleSubmit(async (values) => {
    setError(null)
    try {
      const amount = parseAmountToMinorUnits(values.amount, 'IDR')
      const next = spendFromReserve(period, { id: newId('cold'), date: values.date, amount, description: values.description })
      await runMutation((useCases) => useCases.saveBudget(next, categories))
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The expense could not be saved.')
    }
  })
  return <FormWizardDialog
    open={open}
    title="Spend from Cold money"
    description={`${formatIdr(period.reserveAmount)} available. Your categories and Safe to spend stay the same.`}
    onClose={onClose}
    steps={[{
      label: 'Expense',
      fields: ['description', 'amount', 'date'],
      content: <Stack direction="vertical" gap={3}>
        <AstryxTextField control={control} name="description" label="What was it for?" autoComplete="off" maxLength={100} className="field" />
        <CurrencyAmountField control={control} name="amount" label="Amount (IDR)" inputMode="numeric" placeholder="0" prefix="Rp" className="field" />
        <AstryxDateField control={control} name="date" label="Date" className="field" />
        {error && <Text role="alert" className="form-error">{error}</Text>}
      </Stack>,
    }]}
    validateStep={(_, fields) => trigger(fields as FieldPath<Values>[])}
    onSubmit={onSubmit}
    submitLabel="Spend from Cold money"
    isSaving={saving}
  />
}
