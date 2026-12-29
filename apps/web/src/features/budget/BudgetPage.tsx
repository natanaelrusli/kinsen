import { useEffect, useMemo, useRef, useState } from 'react'
import { nextCategoryColor } from '../../shared/categoryColors'
import { zodResolver } from '@hookform/resolvers/zod'
import { useFieldArray, useForm } from 'react-hook-form'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { createSampleSnapshot, recommendBudget, shouldProposeBudget, type BudgetPeriod, type Category, type DateOnly, type ReserveLogEntry } from '@kinsen/budget-domain'
import { parseDateOnly } from '@kinsen/budget-domain/date-only'
import { formatDate, localToday } from '../../shared/format/date'
import { formatIdr } from '../../shared/format/money'
import { newId } from '../../shared/format/id'
import { Button } from '@astryxdesign/core/Button'
import { AstryxColorField, AstryxDateField, CurrencyAmountField, AstryxSelectField, AstryxTextField } from '../../shared/components/AstryxFields'
import { Icon } from '../../shared/components/Icon'
import { LoadErrorState, PageHeader } from '../../shared/components/Primitives'
import { PageSkeleton } from '../../shared/components/PageSkeleton'
import { Grid } from '@astryxdesign/core/Grid'
import { Stack } from '@astryxdesign/core/Stack'
import { Switch } from '@astryxdesign/core/Switch'
import { CategoryIcon, CategoryIconField } from '../../shared/components/CategoryIcon'
import { useBudgetStore } from '../../shared/state/budget-store'
import { ConfirmationDialog } from '../../shared/components/ConfirmationDialog'
import { BudgetProposalCard } from './BudgetProposalCard'
import { scopedStorageName } from '../../shared/storage-scope'

const dateSchema = z.string().refine((value) => {
  try { parseDateOnly(value); return true } catch { return false }
}, 'Enter a valid calendar date.')

const positiveAmountSchema = z.number().int('Use whole rupiah only.').safe('Amount is too large.').positive('Budget must be greater than zero.')
const nonNegativeAmountSchema = z.number().int('Use whole rupiah only.').safe('Amount is too large.').min(0, 'Amount cannot be negative.')

const categorySchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, 'Name each category.').max(40, 'Keep category names under 40 characters.'),
  mode: z.enum(['DAILY', 'PERIOD', 'SCHEDULED']),
  bucket: z.enum(['FLEXIBLE', 'PLANNED']),
  allocation: nonNegativeAmountSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Choose a valid category color.'),
  icon: z.string().optional(),
  defaultCadence: z.union([z.enum(['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']), z.literal('')]).optional(),
})

function validatePeriodDates(value: { startDate: string; endDate: string }, context: z.RefinementCtx) {
  if (value.endDate < value.startDate) context.addIssue({ code: 'custom', path: ['endDate'], message: 'End date must be on or after the start date.' })
}

function assignedTotal(categories: Array<{ allocation: number }>): number {
  return categories.reduce((sum, category) => sum + (Number(category.allocation) || 0), 0)
}

const budgetSchema = z.object({
  totalAmount: positiveAmountSchema,
  reserveAmount: nonNegativeAmountSchema,
  autoColdMoney: z.boolean(),
  startDate: dateSchema,
  endDate: dateSchema,
  categories: z.array(categorySchema).min(1, 'Add at least one category.'),
}).superRefine((value, context) => {
  validatePeriodDates(value, context)
  value.categories.forEach((category, index) => {
    if (category.mode === 'DAILY' && category.bucket !== 'FLEXIBLE') context.addIssue({ code: 'custom', path: ['categories', index, 'bucket'], message: 'Daily categories belong in the flexible bucket.' })
    if (category.mode === 'SCHEDULED' && category.bucket !== 'PLANNED') context.addIssue({ code: 'custom', path: ['categories', index, 'bucket'], message: 'Scheduled categories belong in the planned bucket.' })
    if (category.mode !== 'SCHEDULED' && category.defaultCadence) context.addIssue({ code: 'custom', path: ['categories', index, 'defaultCadence'], message: 'Only scheduled categories can have a repeat default.' })
  })
  const left = value.totalAmount - (value.autoColdMoney ? 0 : value.reserveAmount) - assignedTotal(value.categories)
  if (value.autoColdMoney ? left < 0 : left !== 0) context.addIssue({ code: 'custom', path: ['totalAmount'], message: left > 0 ? `${formatIdr(left)} is still unassigned. Give it to a category or lower the total.` : `Categories are ${formatIdr(-left)} over the total. Lower a category or raise the total.` })
})

type BudgetFormValues = z.infer<typeof budgetSchema>

const COLD_MONEY_PREF_KEY = scopedStorageName('kinsen.coldMoneyAuto')
const MAX_RESERVE_LOG = 50

/** Whether leftover budget goes to Cold money by itself. On unless the person turned it off on this device. */
function readColdMoneyPreference(): boolean {
  try { return window.localStorage.getItem(COLD_MONEY_PREF_KEY) !== 'off' } catch { return true }
}

const PROPOSAL_DISMISSED_KEY = scopedStorageName('kinsen.budgetProposalDismissed')
const proposalKey = (period: BudgetPeriod) => `${period.id}:${period.startDate}`
function readProposalDismissed(): string | null { try { return window.localStorage.getItem(PROPOSAL_DISMISSED_KEY) } catch { return null } }
function writeProposalDismissed(key: string): void { try { window.localStorage.setItem(PROPOSAL_DISMISSED_KEY, key) } catch { /* only hides the card on this device */ } }

function writeColdMoneyPreference(on: boolean): void {
  try { window.localStorage.setItem(COLD_MONEY_PREF_KEY, on ? 'on' : 'off') } catch { /* preference is a convenience only */ }
}


function categoryFromForm(value: BudgetFormValues['categories'][number]): Category {
  const { defaultCadence, icon, ...category } = value
  return { ...category, ...(icon ? { icon } : {}), ...(defaultCadence ? { defaultCadence } : {}) }
}

function initialValues(period: BudgetPeriod, categories: Category[]): BudgetFormValues {
  return {
    totalAmount: period.totalAmount,
    reserveAmount: period.reserveAmount,
    autoColdMoney: readColdMoneyPreference(),
    startDate: period.startDate,
    endDate: period.endDate,
    categories: categories.map((category) => ({ ...category, icon: category.icon ?? '', defaultCadence: category.defaultCadence ?? '' })),
  }
}

const pad = (value: number) => String(value).padStart(2, '0')

/** First and last day of the calendar month `offset` months from `today`. */
function monthRange(today: string, offset: number): { startDate: string; endDate: string } {
  const [year = 1970, month = 1] = today.split('-').map(Number)
  const first = new Date(Date.UTC(year, month - 1 + offset, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0))
  const format = (date: Date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
  return { startDate: format(first), endDate: format(last) }
}

const typeOptions = [
  { value: 'DAILY', label: 'Daily spending' },
  { value: 'PERIOD', label: 'Spending this period' },
  { value: 'SCHEDULED', label: 'Bills & scheduled' },
]

const typeLabel = { DAILY: 'Daily spending', PERIOD: 'Spending this period', SCHEDULED: 'Bills & scheduled' } as const

export function BudgetPage() {
  const status = useBudgetStore((state) => state.status)
  const initialize = useBudgetStore((state) => state.initialize)
  const snapshot = useBudgetStore((state) => state.snapshot)
  const runMutation = useBudgetStore((state) => state.runMutation)
  const saving = useBudgetStore((state) => state.saving)
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  // ?add=scheduled (from the subscription form) opens a new scheduled row.
  const [addScheduledOnLoad] = useState(() => searchParams.get('add') === 'scheduled')
  const pendingScheduledRow = useRef(addScheduledOnLoad)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [categoryToRemove, setCategoryToRemove] = useState<{ index: number; name: string } | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const fallback = useMemo(() => createSampleSnapshot(localToday()), [])
  const currentPeriod = snapshot?.period ?? fallback.period!
  const currentCategories = snapshot?.categories.length ? snapshot.categories : fallback.categories
  const { control, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm<BudgetFormValues>({
    resolver: zodResolver(budgetSchema),
    defaultValues: initialValues(currentPeriod, currentCategories),
  })
  const { fields, append, remove } = useFieldArray({ control, name: 'categories', keyName: 'fieldKey' })
  const values = watch()
  const referenceIds = useMemo(() => new Set([
    ...(snapshot?.transactions.map((transaction) => transaction.categoryId) ?? []),
    ...(snapshot?.plannedExpenses.map((expense) => expense.categoryId) ?? []),
  ]), [snapshot])

  const [dismissedProposal, setDismissedProposal] = useState<string | null>(readProposalDismissed)
  const savedPeriod = snapshot?.period ?? null
  const autoColdPreference = values.autoColdMoney !== false
  // Cheap: one pass over transactions, and only while a cycle has just ended or just begun.
  const proposal = useMemo(() => {
    if (!snapshot || !savedPeriod || !shouldProposeBudget(savedPeriod, localToday())) return null
    if (dismissedProposal === proposalKey(savedPeriod)) return null
    return recommendBudget(snapshot, localToday(), { reserveFloor: autoColdPreference ? 0 : savedPeriod.reserveAmount })
  }, [snapshot, savedPeriod, dismissedProposal, autoColdPreference])

  function applyProposal() {
    if (!proposal) return
    const byId = new Map(proposal.items.map((item) => [item.categoryId, item.suggested]))
    ;(values.categories ?? []).forEach((category, index) => {
      const suggested = byId.get(category.id)
      if (suggested !== undefined) setValue(`categories.${index}.allocation`, suggested, { shouldDirty: true, shouldValidate: true })
    })
    if (proposal.rollsForward) {
      setValue('startDate', proposal.target.startDate, { shouldDirty: true, shouldValidate: true })
      setValue('endDate', proposal.target.endDate, { shouldDirty: true, shouldValidate: true })
    }
    if (savedPeriod) { writeProposalDismissed(proposalKey(savedPeriod)); setDismissedProposal(proposalKey(savedPeriod)) }
  }
  function dismissProposal() {
    if (!savedPeriod) return
    writeProposalDismissed(proposalKey(savedPeriod)); setDismissedProposal(proposalKey(savedPeriod))
  }

  const total = Number(values.totalAmount) || 0
  const assigned = assignedTotal(values.categories ?? [])
  const autoColdMoney = values.autoColdMoney !== false
  // With the switch on, Cold money is simply whatever the categories leave over.
  const reserve = autoColdMoney ? Math.max(0, total - assigned) : Number(values.reserveAmount) || 0
  const left = total - reserve - assigned
  const assignedShare = total > 0 ? Math.min(100, (assigned + reserve) / total * 100) : 0
  const reserveShare = total > 0 ? Math.min(100, reserve / total * 100) : 0

  function addCategory(scheduled: boolean) {
    const id = newId('category')
    append({ id, name: '', mode: scheduled ? 'SCHEDULED' : 'PERIOD', bucket: scheduled ? 'PLANNED' : 'FLEXIBLE', allocation: 0, color: nextCategoryColor(fields.length), icon: '', defaultCadence: '' })
    setExpanded((current) => new Set(current).add(id))
  }

  useEffect(() => {
    if (!snapshot?.period) return
    reset(initialValues(snapshot.period, snapshot.categories))
    if (!pendingScheduledRow.current) return
    pendingScheduledRow.current = false
    addCategory(true)
    setSearchParams((params) => { params.delete('add'); return params }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, reset, append, setSearchParams])

  /** Puts the unassigned (or over-assigned) amount on the biggest flexible category so the plan adds up. */
  const balanceTarget = useMemo(() => {
    const rows = (values.categories ?? []).map((category, index) => ({ category, index }))
    const flexible = rows.filter(({ category }) => category.bucket === 'FLEXIBLE')
    const pool = flexible.length ? flexible : rows
    return pool.reduce<{ category: (typeof rows)[number]['category']; index: number } | null>((best, row) => (!best || (Number(row.category.allocation) || 0) > (Number(best.category.allocation) || 0) ? row : best), null)
  }, [values.categories])
  const canBalance = left !== 0 && balanceTarget !== null && (Number(balanceTarget.category.allocation) || 0) + left >= 0

  function balance() {
    if (!balanceTarget) return
    setValue(`categories.${balanceTarget.index}.allocation`, (Number(balanceTarget.category.allocation) || 0) + left, { shouldDirty: true, shouldValidate: true })
  }

  const onSubmit = handleSubmit(async (form) => {
    setSubmitError(null)
    const categories = form.categories.map(categoryFromForm)
    const assignedAmount = categories.reduce((sum, category) => sum + category.allocation, 0)
    const reserveAmount = form.autoColdMoney ? form.totalAmount - assignedAmount : form.reserveAmount
    const previous = snapshot?.period
    const change = form.autoColdMoney && previous && !previous.isSample ? reserveAmount - previous.reserveAmount : 0
    const reserveLog: ReserveLogEntry[] = [
      ...(previous?.reserveLog ?? []),
      ...(change !== 0 ? [{ id: newId('cold'), date: localToday() as DateOnly, change, reserveAfter: reserveAmount, reason: 'AUTO_LEFTOVER' as const }] : []),
    ].slice(-MAX_RESERVE_LOG)
    writeColdMoneyPreference(form.autoColdMoney)
    const nextPeriod: BudgetPeriod = {
      id: snapshot?.period?.id ?? newId('budget'),
      totalAmount: form.totalAmount,
      reserveAmount,
      flexibleAllocation: categories.filter((category) => category.bucket === 'FLEXIBLE').reduce((sum, category) => sum + category.allocation, 0),
      plannedAllocation: categories.filter((category) => category.bucket === 'PLANNED').reduce((sum, category) => sum + category.allocation, 0),
      startDate: form.startDate as DateOnly,
      endDate: form.endDate as DateOnly,
      isSample: false,
      ...(reserveLog.length ? { reserveLog } : {}),
    }
    try {
      await runMutation((useCases) => useCases.saveBudget(nextPeriod, categories))
      navigate('/')
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Budget could not be saved.')
    }
  })

  if (status === 'loading') return <PageSkeleton variant="form" label="Loading your budget" />
  if (status === 'error' || !snapshot) return <LoadErrorState onRetry={() => void initialize()} />
  const dateRange = `${formatDate(currentPeriod.startDate)} — ${formatDate(currentPeriod.endDate)}`
  const balanced = left === 0 && total > 0
  const categoryErrors = [
    ...fields.flatMap((_, index) => {
      const item = errors.categories?.[index]
      const message = item?.name?.message ?? item?.allocation?.message ?? item?.bucket?.message ?? item?.mode?.message ?? item?.defaultCadence?.message
      return message ? [message] : []
    }),
    typeof errors.categories?.message === 'string' ? errors.categories.message : undefined,
  ].filter((message): message is string => typeof message === 'string')
  const balanceMessage = errors.totalAmount?.message
  const reserveLog = snapshot.period?.reserveLog ?? []
  return (
    <Stack as="section" className="budget-page" gap={0}>
      <PageHeader eyebrow="YOUR PLAN" title="Budget settings" description={snapshot?.period?.isSample ? 'A starter plan is ready. Shape it around the money you actually have.' : `Set the limits that keep this period safe. Current period: ${dateRange}.`} />
      {snapshot?.period?.isSample && <aside className="sample-note"><span className="sample-note-mark" aria-hidden="true">i</span><p><strong>Starter budget</strong> — these amounts are examples. Save your own plan to make it yours.</p></aside>}
      {proposal && <BudgetProposalCard proposal={proposal} categories={snapshot.categories} onApply={applyProposal} onDismiss={dismissProposal} />}
      <form className="budget-form budget-simple" onSubmit={onSubmit} noValidate>
        <section className="form-section" aria-labelledby="budget-period-title">
          <Stack className="section-title-row" direction="horizontal" align="end" justify="between" gap={3}>
            <Stack direction="vertical" gap={1}>
              <p className="eyebrow">1 · YOUR MONEY</p>
              <h2 id="budget-period-title">How much, and for when?</h2>
              <p>Both the start and end day are included.</p>
            </Stack>
            <Stack className="period-presets" direction="horizontal" gap={2}>
              <Button label="This month" variant="secondary" size="sm" type="button" onClick={() => { const range = monthRange(localToday(), 0); setValue('startDate', range.startDate, { shouldDirty: true, shouldValidate: true }); setValue('endDate', range.endDate, { shouldDirty: true, shouldValidate: true }) }} />
              <Button label="Next month" variant="secondary" size="sm" type="button" onClick={() => { const range = monthRange(localToday(), 1); setValue('startDate', range.startDate, { shouldDirty: true, shouldValidate: true }); setValue('endDate', range.endDate, { shouldDirty: true, shouldValidate: true }) }} />
            </Stack>
          </Stack>
          <Grid className="budget-form-grid" columns={{ minWidth: 220, max: 2 }} gap={3}>
            <CurrencyAmountField control={control} name="totalAmount" label="Total budget" prefix="Rp" className="field" />
            {!autoColdMoney && <CurrencyAmountField control={control} name="reserveAmount" label="Cold money" prefix="Rp" description="Kept aside — never counted as spendable." className="field" />}
            <AstryxDateField control={control} name="startDate" label="Start date" className="field" />
            <AstryxDateField control={control} name="endDate" label="End date" className="field" />
          </Grid>
          <Switch
            label="Send leftover to Cold money"
            description={autoColdMoney ? 'Money you don’t give to a category stays here as Cold money, kept out of your safe-to-spend number. Each change is logged below.' : 'Off: you set Cold money yourself, and every rupiah must be assigned before you can save.'}
            labelPosition="start"
            labelSpacing="spread"
            value={autoColdMoney}
            onChange={(on) => setValue('autoColdMoney', on, { shouldDirty: true, shouldValidate: true })}
          />
        </section>

        <section className="form-section" aria-labelledby="budget-categories-title">
          <Stack className="section-title-row" direction="horizontal" align="end" justify="between" gap={3}>
            <Stack direction="vertical" gap={1}>
              <p className="eyebrow">2 · WHERE IT GOES</p>
              <h2 id="budget-categories-title">Give each category an amount</h2>
              <p>{autoColdMoney ? 'Whatever you leave unassigned becomes Cold money.' : 'Everything left after your Cold money should be assigned.'}</p>
            </Stack>
            <Button label="Add category" variant="secondary" type="button" icon={<Icon name="plus" size={17} />} onClick={() => addCategory(false)} />
          </Stack>

          <Stack className={`allocation-meter${balanced ? ' is-balanced' : left < 0 ? ' is-over' : ''}`} direction="vertical" gap={2} role="status" aria-live="polite">
            <Stack direction="horizontal" align="center" justify="between" gap={3}>
              <strong>{autoColdMoney && balanced && reserve > 0 ? `${formatIdr(reserve)} will stay as Cold money` : balanced ? 'Every rupiah has a place' : left > 0 ? `${formatIdr(left)} left to assign` : left < 0 ? `${formatIdr(-left)} over your total` : 'Enter your total budget'}</strong>
              <span>{formatIdr(assigned)} of {formatIdr(Math.max(0, total - reserve))} assigned</span>
            </Stack>
            <span className="allocation-track" aria-hidden="true"><span className="allocation-track-reserve" style={{ width: `${reserveShare}%` }} /><span className="allocation-track-assigned" style={{ width: `${Math.max(0, assignedShare - reserveShare)}%` }} /></span>
            <Grid className="allocation-stats" columns={{ minWidth: 120, max: 4 }} gap={2}>
              <span className="allocation-stat"><span>Total</span><strong>{formatIdr(total)}</strong></span>
              <span className="allocation-stat"><span>Cold money</span><strong>{formatIdr(reserve)}</strong></span>
              <span className="allocation-stat"><span>Assigned</span><strong>{formatIdr(assigned)}</strong></span>
              <span className="allocation-stat"><span>{left < 0 ? 'Over' : 'Left'}</span><strong>{formatIdr(Math.abs(left))}</strong></span>
            </Grid>
            {left !== 0 && total > 0 && canBalance && balanceTarget && <Button className="allocation-fix" label={left > 0 ? `Add ${formatIdr(left)} to ${balanceTarget.category.name || 'first category'}` : `Take ${formatIdr(-left)} from ${balanceTarget.category.name || 'first category'}`} variant="secondary" size="sm" type="button" onClick={balance} />}
          </Stack>

          <Stack className="category-rows" direction="vertical" gap={2}>
            {fields.map((field, index) => {
              const used = referenceIds.has(field.id)
              const row = values.categories?.[index]
              const open = expanded.has(field.id)
              return (
                <article className="category-row" key={field.fieldKey}>
                  <Stack className="category-row-main" direction="horizontal" align="end" gap={2}>
                    <span className="category-row-icon"><CategoryIcon icon={row?.icon} color={row?.color ?? field.color} /></span>
                    <AstryxTextField control={control} name={`categories.${index}.name`} label="Category name" placeholder="Category name" maxLength={40} className="field category-name-field" />
                    <CurrencyAmountField control={control} name={`categories.${index}.allocation`} label="Amount" prefix="Rp" className="field category-amount-field" />
                    <Button className="category-row-toggle" label={open ? `Hide options for ${row?.name || 'category'}` : `More options for ${row?.name || 'category'}`} isIconOnly icon={<Icon name="chevron" size={17} />} variant="ghost" type="button" aria-expanded={open} onClick={() => setExpanded((current) => { const next = new Set(current); if (next.has(field.id)) next.delete(field.id); else next.add(field.id); return next })} />
                    <Button className="icon-button danger-icon" label={`Remove ${row?.name || 'category'}`} isIconOnly icon={<Icon name="trash" size={17} />} variant="ghost" type="button" isDisabled={used || fields.length === 1} tooltip={used ? 'This category has saved activity and cannot be removed.' : 'Remove category'} onClick={() => setCategoryToRemove({ index, name: row?.name || 'category' })} />
                  </Stack>
                  <span className="category-row-type">{row ? typeLabel[row.mode] : ''}{row?.mode === 'PERIOD' ? ` · ${row.bucket === 'PLANNED' ? 'planned' : 'flexible'}` : ''}{total > 0 && row ? ` · ${Math.round((Number(row.allocation) || 0) / total * 100)}% of total` : ''}</span>
                  {open && <Grid className="category-settings-grid" columns={{ minWidth: 160, max: 3 }} gap={2}>
                    <AstryxSelectField control={control} name={`categories.${index}.mode`} label="Type" options={typeOptions} onValueChange={(value) => { if (value === 'DAILY') setValue(`categories.${index}.bucket`, 'FLEXIBLE'); if (value === 'SCHEDULED') setValue(`categories.${index}.bucket`, 'PLANNED'); if (value !== 'SCHEDULED') setValue(`categories.${index}.defaultCadence`, '') }} className="field" />
                    {row?.mode === 'PERIOD' && <AstryxSelectField control={control} name={`categories.${index}.bucket`} label="Counts as" options={[{ value: 'FLEXIBLE', label: 'Flexible' }, { value: 'PLANNED', label: 'Planned' }]} className="field" />}
                    {row?.mode === 'SCHEDULED' && <AstryxSelectField control={control} name={`categories.${index}.defaultCadence`} label="Default repeat" options={[{ value: '', label: 'No default' }, { value: 'WEEKLY', label: 'Weekly' }, { value: 'MONTHLY', label: 'Monthly' }, { value: 'QUARTERLY', label: 'Quarterly' }, { value: 'YEARLY', label: 'Yearly' }]} className="field default-cadence-field" />}
                    <AstryxColorField control={control} name={`categories.${index}.color`} label="Color" className="field" />
                    <CategoryIconField control={control} name={`categories.${index}.icon`} />
                  </Grid>}
                </article>
              )
            })}
          </Stack>
          {categoryErrors.length > 0 && <p className="form-error" role="alert">{categoryErrors.join(' ')}</p>}
        </section>

        <Stack className="budget-actions" direction="horizontal" align="center" justify="between" gap={3}>
          <span className={`budget-actions-note${balanceMessage || submitError ? ' is-error' : ''}`} role={balanceMessage || submitError ? 'alert' : undefined}>{submitError ?? balanceMessage ?? (errors.endDate?.message || (balanced ? 'Ready to save.' : 'Assign the rest of your budget to save.'))}</span>
          <Button label={saving ? 'Saving…' : 'Save budget'} variant="primary" className="button button-primary" type="submit" isDisabled={saving} />
        </Stack>
      </form>
      {reserveLog.length > 0 && (
        <section className="form-section cold-money-log" aria-labelledby="cold-money-log-title">
          <Stack direction="vertical" gap={1}>
            <p className="eyebrow">COLD MONEY LOG</p>
            <h2 id="cold-money-log-title">Why your Cold money changed</h2>
            <p>Saving with “Send leftover to Cold money” on moves whatever you didn’t assign into Cold money. Assigning more later takes it back out.</p>
          </Stack>
          <Stack as="ul" className="cold-money-log-list" direction="vertical" gap={2}>
            {[...reserveLog].reverse().map((entry) => (
              <li className="cold-money-log-item" key={entry.id}>
                <span className="cold-money-log-date">{formatDate(entry.date, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                <span className="cold-money-log-text">{entry.reason === 'EXPENSE' ? `Spent: ${entry.note ?? 'Expense'}` : entry.change > 0 ? 'Leftover moved to Cold money' : 'Assigned more, so Cold money gave it back'}</span>
                <strong className="cold-money-log-amount">{entry.change > 0 ? '+' : '−'}{formatIdr(Math.abs(entry.change))}</strong>
                <span className="cold-money-log-balance">Now {formatIdr(entry.reserveAfter)}</span>
              </li>
            ))}
          </Stack>
        </section>
      )}
      <ConfirmationDialog
        open={categoryToRemove !== null}
        title={categoryToRemove ? `Remove “${categoryToRemove.name}”?` : 'Remove category?'}
        description="This removes the category from the budget form. Its amount becomes unassigned until you give it to another category."
        confirmLabel="Remove category"
        onClose={() => setCategoryToRemove(null)}
        onConfirm={() => {
          if (!categoryToRemove) return
          remove(categoryToRemove.index)
          setCategoryToRemove(null)
        }}
      />
    </Stack>
  )
}
