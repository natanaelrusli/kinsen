import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { useToast } from '@astryxdesign/core/Toast'
import type { Category, DateOnly, Transaction } from '@kinsen/budget-domain'
import { parseDateOnly } from '@kinsen/budget-domain/date-only'
import { formatIdr } from '../../shared/format/money'
import { useIsMobile } from '../../shared/hooks/use-is-mobile'
import { newId } from '../../shared/format/id'
import { announceExpenseSaved } from '../../shared/components/Celebration'
import { useBudgetStore } from '../../shared/state/budget-store'
import { useAssetStore } from '../../shared/state/asset-store'
import { celebrationShowsFeedback, useSettingsStore } from '../../shared/state/settings-store'

export const transactionSchema = z.object({
  description: z.string().trim().min(1, 'Add a short description.').max(100, 'Keep the description under 100 characters.'),
  categoryId: z.string().min(1, 'Choose a category.'),
  amount: z.number().int('Use whole rupiah only.').safe('Amount is too large.').positive('Amount must be greater than zero.'),
  date: z.string().refine((value) => {
    try { parseDateOnly(value); return true } catch { return false }
  }, 'Enter a valid calendar date.'),
  commitmentKey: z.string().optional(),
  paidFromAssetId: z.string(),
})

/** How long the "Saved" confirmation stays on the button before the form closes. */
const SAVED_HOLD_MS = 700

export type TransactionFormValues = z.infer<typeof transactionSchema>
const TRANSACTION_FORM_FIELDS = [
  { name: 'description', label: 'Description' },
  { name: 'amount', label: 'Amount' },
  { name: 'categoryId', label: 'Category' },
  { name: 'date', label: 'Date' },
  { name: 'commitmentKey', label: 'Commitment' },
  { name: 'paidFromAssetId', label: 'Paid from' },
] as const

export type TransactionFormProps = {
  open: boolean
  initial?: Transaction | null
  initialDate?: DateOnly
  linkedOccurrence?: { plannedExpenseId: string; dueDate: DateOnly } | null
  prefill?: { description: string; amount: number; paidFromAssetId?: string } | null
  onClose: () => void
}

export function useTransactionForm({ open, initial = null, initialDate, linkedOccurrence = null, prefill = null, onClose }: TransactionFormProps) {
  const snapshot = useBudgetStore((state) => state.snapshot)
  const overview = useBudgetStore((state) => state.overview)
  const runMutation = useBudgetStore((state) => state.runMutation)
  const toast = useToast()
  const isMobile = useIsMobile()
  const saving = useBudgetStore((state) => state.saving)
  const assetData = useAssetStore((state) => state.data)
  const assetStatus = useAssetStore((state) => state.status)
  const initializeAssets = useAssetStore((state) => state.initialize)
  const linkedAssetEntry = initial ? assetData.assetEntries.find((entry) => entry.budgetTransactionId === initial.id && entry.kind === 'DEBIT') : undefined
  const paidFromAssets = assetData.assets.filter((asset) => asset.balanceMode === 'LEDGER' && (!asset.archivedAt || asset.id === linkedAssetEntry?.assetId))
  const linkedCharge = initial ? assetData.liabilityEntries.find((entry) => entry.budgetTransactionId === initial.id && entry.kind === 'CHARGE') : undefined
  const creditCards = assetData.liabilities.filter((item) => item.type === 'CREDIT_CARD' && (!item.archivedAt || item.id === linkedCharge?.liabilityId))
  const paidFromAssetId = linkedAssetEntry?.assetId ?? linkedCharge?.liabilityId ?? ''
  const preferredAccountId = useSettingsStore((state) => state.defaultPaidFromAssetId)
  // New expenses start on the user's default account, as long as it is still an active ledger account.
  const defaultPaidFromId = !initial && preferredAccountId && paidFromAssets.some((asset) => asset.id === preferredAccountId && !asset.archivedAt) ? preferredAccountId : ''
  useLayoutEffect(() => {
    if (open && assetStatus === 'idle') void initializeAssets()
  }, [open, assetStatus, initializeAssets])
  const [makeDefault, setMakeDefault] = useState(false)
  const [saved, setSaved] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [validationAttempt, setValidationAttempt] = useState(0)
  const period = snapshot?.period
  const occurrences = overview?.occurrences ?? []
  const today = overview?.today ?? period?.startDate ?? ''
  const matchingOccurrence = linkedOccurrence ? occurrences.find((item) => item.plannedExpenseId === linkedOccurrence.plannedExpenseId && item.dueDate === linkedOccurrence.dueDate) : undefined
  const defaultValues: TransactionFormValues = {
    description: initial?.description ?? prefill?.description ?? '',
    categoryId: initial?.categoryId ?? matchingOccurrence?.categoryId ?? snapshot?.categories[0]?.id ?? '',
    amount: initial?.amount ?? matchingOccurrence?.outstandingAmount ?? prefill?.amount ?? 0,
    date: initial?.date ?? initialDate ?? today,
    commitmentKey: initial?.plannedExpenseId && initial.plannedOccurrenceDate
      ? `${initial.plannedExpenseId}|${initial.plannedOccurrenceDate}`
      : matchingOccurrence ? `${matchingOccurrence.plannedExpenseId}|${matchingOccurrence.dueDate}` : '',
    paidFromAssetId: paidFromAssetId || (prefill?.paidFromAssetId && paidFromAssets.some((a) => a.id === prefill.paidFromAssetId) ? prefill.paidFromAssetId : defaultPaidFromId),
  }
  const { control, handleSubmit, reset, setValue, getValues, formState: { errors, isDirty } } = useForm<TransactionFormValues>({
    resolver: zodResolver(transactionSchema),
    defaultValues,
    mode: 'onBlur',
    reValidateMode: 'onChange',
    shouldFocusError: false,
  })

  const selectedAssetId = useWatch({ control, name: 'paidFromAssetId' })
  /** Offered whenever an account is picked that is not already the default. */
  const canMakeDefault = Boolean(selectedAssetId) && selectedAssetId !== preferredAccountId && !creditCards.some((card) => card.id === selectedAssetId)

  const openRef = useRef(open)
  useLayoutEffect(() => {
    openRef.current = open
    if (open) setSaved(false)
  }, [open])

  useLayoutEffect(() => {
    // The post-save account refresh changes paidFromAssetId; do not flash old values behind "Saved".
    if (!open || saved) return
    setMakeDefault(false)
    setSubmitError(null)
    setValidationAttempt(0)
    reset(defaultValues)
  }, [open, saved, initial, initialDate, linkedOccurrence?.plannedExpenseId, linkedOccurrence?.dueDate, prefill?.description, prefill?.amount, paidFromAssetId, reset])

  function announceSaved() {
    if (initial) return
    // The celebration replaces the toast whenever it will actually be visible.
    if (!celebrationShowsFeedback(useSettingsStore.getState())) toast({ body: 'Expense added', uniqueID: 'expense-added' })
    announceExpenseSaved()
  }
  const finishSaving = useEffectEvent(() => onClose())
  useEffect(() => {
    if (!open || !saved) return
    const timer = window.setTimeout(finishSaving, SAVED_HOLD_MS)
    return () => {
      window.clearTimeout(timer)
      // Runs however the form closes, so the feedback is not hidden behind the dialog backdrop.
      announceSaved()
    }
  }, [open, saved])

  // Accounts load lazily; fill the default in once they arrive without wiping what the user already typed.
  useLayoutEffect(() => {
    if (open && defaultPaidFromId && !getValues('paidFromAssetId')) setValue('paidFromAssetId', defaultPaidFromId)
  }, [open, defaultPaidFromId, getValues, setValue])

  const validationIssues = TRANSACTION_FORM_FIELDS.flatMap(({ name, label }) => {
    const message = errors[name]?.message
    return typeof message === 'string' ? [{ name, label, message }] : []
  })

  // While "Saved" shows, the refreshed budget must not drop the just-paid bill or the default toggle from view.
  const savedCommitmentKey = saved ? getValues('commitmentKey') : undefined
  const eligibleOccurrences = occurrences.filter((item) => item.outstandingAmount > 0 || `${item.plannedExpenseId}|${item.dueDate}` === savedCommitmentKey || (initial?.plannedExpenseId === item.plannedExpenseId && initial.plannedOccurrenceDate === item.dueDate))
  const categories = snapshot?.categories ?? []
  /** Short "Rp X left" / "Rp X over" text per category; categories without an allocation have none. */
  const categoryRemaining = Object.fromEntries((overview?.categorySummaries ?? []).flatMap(({ category, remainingAllocation, overspent }) =>
    category.allocation > 0 ? [[category.id, overspent ? `${formatIdr(-remainingAllocation)} over` : `${formatIdr(remainingAllocation)} left`]] : []))

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null)
    setValidationAttempt(0)
    // A second submit while "Saved" shows would record the expense twice.
    if (!period || saving || saved) return
    const [plannedExpenseId, plannedOccurrenceDate] = values.commitmentKey ? values.commitmentKey.split('|') : []
    const transaction: Transaction = {
      id: initial?.id ?? newId('transaction'),
      description: values.description.trim(),
      categoryId: values.categoryId,
      amount: values.amount,
      date: values.date,
      ...(initial ? (initial.createdAt != null ? { createdAt: initial.createdAt } : {}) : { createdAt: Date.now() }),
      ...(plannedExpenseId && plannedOccurrenceDate ? { plannedExpenseId, plannedOccurrenceDate } : {}),
    }
    try {
      await runMutation((useCases) => useCases.saveTransaction(transaction, values.paidFromAssetId || null))
      if (makeDefault && values.paidFromAssetId) useSettingsStore.getState().setDefaultPaidFromAssetId(values.paidFromAssetId)
      if (linkedAssetEntry || linkedCharge || values.paidFromAssetId) void useAssetStore.getState().refreshAndSync().catch(() => undefined)
      // The form can be dismissed mid-save; then there is no button left to confirm on.
      if (openRef.current) setSaved(true)
      else announceSaved()
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Expense could not be saved.')
    }
  }, (invalid) => {
    setSubmitError(null)
    setValidationAttempt((attempt) => attempt + 1)
    // The inline summary can sit off-screen on a phone, so surface the problem as a toast too.
    // On desktop the summary is in view and takes focus, and a toast would cover the Save button.
    if (!isMobile) return
    const labels = TRANSACTION_FORM_FIELDS.filter(({ name }) => invalid[name]).map(({ label }) => label)
    toast({ type: 'error', body: labels.length ? `Check ${labels.join(', ')}` : 'Check the highlighted fields', uniqueID: 'expense-invalid' })
  })

  return {
    control, setValue, onSubmit, validationIssues, validationAttempt, submitError, saving, saved, assetStatus, isDirty,
    initial, period, today, categories, categoryRemaining, canMakeDefault: canMakeDefault || (saved && makeDefault), makeDefault, setMakeDefault, eligibleOccurrences, paidFromAssets, creditCards,
    title: initial ? 'Edit expense' : 'Add expense',
    submitLabel: assetStatus === 'loading' && initial ? 'Loading accounts…' : 'Save expense',
    isSubmitDisabled: Boolean(initial && assetStatus !== 'ready'),
    /** Prefills from a parsed bank notification. A date outside the budget period is ignored. */
    applyNotification: (result: { amount: number | null; date: DateOnly | null; description: string | null }): { dateIgnored: DateOnly | null } => {
      const options = { shouldValidate: true, shouldDirty: true }
      if (result.amount !== null) setValue('amount', result.amount, options)
      if (result.description !== null) setValue('description', result.description, options)
      if (result.date === null) return { dateIgnored: null }
      if (period && result.date >= period.startDate && result.date <= period.endDate) {
        setValue('date', result.date, options)
        return { dateIgnored: null }
      }
      return { dateIgnored: result.date }
    },
    categoryCreated: (category: Category) => setValue('categoryId', category.id, { shouldValidate: true, shouldDirty: true }),
    linkedOccurrenceChanged: (value: string) => {
      const occurrence = eligibleOccurrences.find((item) => `${item.plannedExpenseId}|${item.dueDate}` === value)
      if (occurrence) setValue('categoryId', occurrence.categoryId, { shouldValidate: true })
    },
  }
}
