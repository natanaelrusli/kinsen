import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch, type FieldPath } from 'react-hook-form'
import { z } from 'zod'
import type { AssetAccount, AssetEntry, AssetType, AssetPurpose, AssetValuation, DateOnly, LiabilityAccount, LiabilityEntry, LiabilityType } from '@kinsen/budget-domain'
import { assetBalanceMode, assetTypeLabels, convertMinorUnitsToIdr, liabilityTypeLabels, parseAmountToMinorUnits, supportedAssetCurrencies } from '@kinsen/budget-domain'
import { parseDateOnly } from '@kinsen/budget-domain/date-only'
import { localToday } from '../../shared/format/date'
import { newId } from '../../shared/format/id'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { Selector } from '@astryxdesign/core/Selector'
import {
  CurrencyAmountField,
  AstryxDateField,
  AstryxSelectField,
  AstryxTextAreaField,
  AstryxTextField,
} from '../../shared/components/AstryxFields'
import { FormWizardDialog } from '../../shared/components/FormWizard'
import type { AssetOpeningRecord } from '../../infrastructure/repositories/asset-repository'
import { Button } from '@astryxdesign/core/Button'
import { Stack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { calculateGoldValueIdr, createGoldValuation, goldPriceSources, normalizeGoldDecimal, type GoldPriceSource } from '@kinsen/budget-domain'
import { useAssetStore } from '../../shared/state/asset-store'
import { formatIdr } from '../../shared/format/money'
import { goldProductKey, goldProductLabel, valuationOrder } from './GoldValueDetails'
import { randomUUID } from '../../shared/format/id'

const ASSET_TYPES = ['CASH', 'BANK_ACCOUNT', 'E_WALLET', 'DEPOSIT', 'MUTUAL_FUND', 'STOCK_ETF', 'GOLD', 'FOREIGN_CURRENCY', 'OTHER'] as const satisfies readonly AssetType[]
const LIABILITY_TYPES = ['CREDIT_CARD', 'PAY_LATER', 'INSTALLMENT', 'LOAN', 'OTHER'] as const satisfies readonly LiabilityType[]
const PURPOSES = ['', 'DAILY_CASH', 'PROTECTED_SAVINGS', 'INVESTMENT', 'OTHER'] as const
const currencies = supportedAssetCurrencies()
const dateOnly = z.string().refine((value) => {
  try { parseDateOnly(value); return true } catch { return false }
}, 'Enter a valid calendar date.')


function SubmitError({ children }: { children: string | null }) {
  return children ? <p className="form-error" role="alert">{children}</p> : null
}

export function AssetForm({ open, initial, today = localToday(), saving, onClose, onSave }: {
  open: boolean
  initial?: AssetAccount | null
  today?: DateOnly
  saving: boolean
  onClose: () => void
  onSave: (asset: AssetAccount, openingRecord?: AssetOpeningRecord) => Promise<void>
}) {
  const schema = z.object({
    name: z.string().trim().min(1, 'Add an asset name.').max(100),
    type: z.enum(ASSET_TYPES),
    institution: z.string().trim().min(1, 'Add a bank, institution, or holding place.').max(100),
    purpose: z.enum(PURPOSES),
    nativeCurrency: z.string().min(3).max(3),
    notes: z.string().max(1000),
    openingAmount: z.string().min(1, 'Enter an opening value.'),
    openingDate: dateOnly,
    exchangeRate: z.string(),
    rateDate: dateOnly,
    pricingMethod: z.enum(['MANUAL', 'AUTOMATIC']),
    priceSource: z.string(),
    goldProduct: z.string(),
    units: z.string(),
  })
  type Values = z.infer<typeof schema>
  const defaults: Values = {
    name: initial?.name ?? '',
    type: initial?.type ?? 'BANK_ACCOUNT',
    institution: initial?.institution ?? '',
    purpose: initial?.purpose ?? '',
    nativeCurrency: initial?.nativeCurrency ?? 'IDR',
    notes: initial?.notes ?? '',
    openingAmount: '0',
    openingDate: initial?.createdAt ?? today,
    exchangeRate: (initial?.nativeCurrency ?? 'IDR') === 'IDR' ? '1' : '',
    rateDate: today,
    pricingMethod: initial?.goldPricing ? 'AUTOMATIC' : 'MANUAL',
    priceSource: initial?.goldPricing?.source ?? '',
    goldProduct: initial?.goldPricing ? goldProductKey(initial.goldPricing) : '',
    units: initial?.goldPricing?.units ?? '',
  }
  const { control, handleSubmit, reset, setValue, watch, trigger, setError, getValues } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults })
  const [submitError, setSubmitError] = useState<string | null>(null)
  const assetType = watch('type')
  const currency = watch('nativeCurrency')
  const isLedger = assetBalanceMode(assetType) === 'LEDGER'
  const isInitial = !initial
  const automatic = assetType === 'GOLD' && watch('pricingMethod') === 'AUTOMATIC'
  const priceSource = watch('priceSource') as GoldPriceSource | ''
  const productKey = watch('goldProduct')
  const units = watch('units')
  const prices = useAssetStore(state => state.goldPrices)
  const loadGoldPrices = useAssetStore(state => state.loadGoldPrices)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [retry, setRetry] = useState(0)
  const quotes = priceSource ? prices[priceSource]?.quotes ?? [] : []
  const selectedQuote = quotes.find(quote => goldProductKey(quote) === productKey)
  let preview: string | null = null
  try { if (selectedQuote) preview = formatIdr(calculateGoldValueIdr(units, selectedQuote.sellPrice)) } catch { /* Input validation is shown on submit. */ }
  useEffect(() => {
    if (!open || !automatic || !priceSource) return
    let active = true
    setCatalogLoading(true)
    setCatalogError(null)
    void loadGoldPrices(priceSource, retry > 0).catch(error => {
      if (active) setCatalogError(error instanceof Error ? error.message : 'Gold prices are currently unavailable.')
    }).finally(() => { if (active) setCatalogLoading(false) })
    return () => { active = false }
  }, [open, automatic, priceSource, loadGoldPrices, retry])

  useLayoutEffect(() => {
    if (!open) return
    setSubmitError(null)
    reset({ ...defaults, openingDate: today, rateDate: today })
    setRetry(0)
    setCatalogError(null)
  }, [open, initial, today, reset])

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null)
    try {
      const mode = assetBalanceMode(values.type)
      const openingDate = initial?.createdAt ?? values.openingDate
      const asset: AssetAccount = {
        id: initial?.id ?? newId('asset'),
        name: values.name.trim(),
        type: values.type,
        institution: values.institution.trim(),
        nativeCurrency: mode === 'LEDGER' ? 'IDR' : values.nativeCurrency,
        balanceMode: mode,
        createdAt: initial?.createdAt ?? openingDate,
        ...(values.purpose ? { purpose: values.purpose as AssetPurpose } : {}),
        ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
        ...(initial?.archivedAt ? { archivedAt: initial.archivedAt } : {}),
      }
      if (automatic) {
        if (initial && initial.nativeCurrency !== 'IDR') throw new Error('Automatic pricing requires an IDR gold asset.')
        const normalizedUnits = normalizeGoldDecimal(values.units)
        const previous = initial?.goldPricing
        const changed = !previous || goldProductKey(previous) !== values.goldProduct || previous.units !== normalizedUnits
        if (!values.priceSource || !values.goldProduct) throw new Error('Choose a price source and an exact gold product.')
        if (changed && (!selectedQuote || catalogError || catalogLoading)) throw new Error('A usable gold price is required. Retry gold prices and select your product.')
        const product = selectedQuote ?? previous
        if (!product || goldProductKey(product) !== values.goldProduct) throw new Error('Price unavailable for the selected gold product. Retry gold prices.')
        asset.nativeCurrency = 'IDR'
        asset.createdAt = initial?.createdAt ?? today
        asset.goldPricing = { source: product.source, materialType: product.materialType, weightGrams: product.weightGrams, lineKey: product.lineKey, units: normalizedUnits, revision: changed ? randomUUID() : previous!.revision }
        if (changed) {
          if (!selectedQuote || selectedQuote.recordedDate > today) throw new Error("Gold price is dated after today's valuation date.")
          const latest = useAssetStore.getState().data.valuations.filter(item => item.assetId === asset.id && item.asOfDate <= today && item.goldQuote && goldProductKey(item.goldQuote) === goldProductKey(selectedQuote)).sort(valuationOrder).at(-1)
          if (latest?.goldQuote && selectedQuote.recordedDate < latest.goldQuote.recordedDate) throw new Error('Received an older gold price. Last saved value retained.')
          await onSave(asset, { valuation: createGoldValuation(asset, selectedQuote, today, Date.now(), newId('valuation')) })
        } else await onSave(asset)
        onClose()
        return
      }
      if (initial) {
        await onSave(asset)
      } else if (mode === 'LEDGER') {
        const amountMinor = parseAmountToMinorUnits(values.openingAmount, 'IDR')
        const entry: AssetEntry = { id: newId('asset-entry'), assetId: asset.id, date: openingDate, kind: 'OPENING_BALANCE', amountMinor, note: 'Opening balance' }
        await onSave(asset, { entry })
      } else {
        const nativeAmountMinor = parseAmountToMinorUnits(values.openingAmount, asset.nativeCurrency)
        const exchangeRate = asset.nativeCurrency === 'IDR' ? '1' : values.exchangeRate.trim()
        const rateDate = asset.nativeCurrency === 'IDR' ? openingDate : values.rateDate
        const valuation: AssetValuation = {
          id: newId('valuation'), assetId: asset.id, asOfDate: openingDate, nativeAmountMinor,
          nativeCurrency: asset.nativeCurrency, exchangeRate, rateDate,
          valueIdr: convertMinorUnitsToIdr(nativeAmountMinor, asset.nativeCurrency, exchangeRate),
          source: 'MANUAL', recordedAt: Date.now(), note: 'Opening valuation',
        }
        await onSave(asset, { valuation })
      }
      onClose()
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Asset could not be saved.')
    }
  })

  return (
    <FormWizardDialog
      open={open}
      title={initial ? 'Edit asset details' : 'Add an asset'}
      description="Track the value separately from money safe to spend. Values are saved on this device."
      onClose={onClose}
      steps={[
        {
          label: 'Details',
          fields: ['name', 'type', 'purpose', 'institution', 'nativeCurrency'],
          content: <>
            <AstryxTextField control={control} name="name" label="Name" autoComplete="off" maxLength={100} className="field" />
            <Stack direction="vertical" gap={3}>
              <AstryxSelectField
                control={control}
                name="type"
                label="Asset type"
                className="field"
                options={ASSET_TYPES.map((type) => ({ value: type, label: assetTypeLabels[type] }))}
                onValueChange={(value) => {
                  if (assetBalanceMode(value as AssetType) === 'LEDGER') {
                    setValue('nativeCurrency', 'IDR')
                    setValue('exchangeRate', '1')
                  } else if (value === 'FOREIGN_CURRENCY' && currency === 'IDR') {
                    setValue('nativeCurrency', 'USD')
                    setValue('exchangeRate', '')
                  }
                }}
              />
              <AstryxSelectField
                control={control}
                name="purpose"
                label="Purpose"
                className="field"
                options={[
                  { value: '', label: 'No purpose tag' },
                  { value: 'DAILY_CASH', label: 'Daily-use cash' },
                  { value: 'PROTECTED_SAVINGS', label: 'Protected savings' },
                  { value: 'INVESTMENT', label: 'Investment' },
                  { value: 'OTHER', label: 'Other' },
                ]}
              />
            </Stack>
            <Stack direction="vertical" gap={3}>
              <AstryxTextField control={control} name="institution" label="Bank / institution / place" autoComplete="off" maxLength={100} className="field" />
              <AstryxSelectField
                control={control}
                name="nativeCurrency"
                label="Currency"
                className="field"
                options={currencies.map((code) => ({ value: code, label: code }))}
                isDisabled={isLedger || automatic}
                onValueChange={(value) => setValue('exchangeRate', value === 'IDR' ? '1' : '')}
                description="Cash-like ledger accounts use IDR. Use Foreign currency for manually converted FX holdings."
              />
            </Stack>
            {assetType === 'GOLD' && <AstryxSelectField control={control} name="pricingMethod" label="Pricing method" options={[{ value: 'MANUAL', label: 'Manual value' }, ...(!initial || initial.nativeCurrency === 'IDR' ? [{ value: 'AUTOMATIC', label: 'Automatic gold price' }] : [])]} onValueChange={value => { if (value === 'AUTOMATIC') setValue('nativeCurrency', 'IDR') }} description={initial && initial.nativeCurrency !== 'IDR' ? 'Automatic pricing requires an IDR gold asset. This asset can still be valued manually.' : 'Automatic pricing uses the selected product’s retail purchase price.'} />}
          </>,
        },
        {
          label: automatic ? 'Gold pricing' : isInitial ? 'Opening value' : 'Notes',
          fields: automatic ? ['priceSource', 'goldProduct', 'units', 'notes'] : isInitial ? ['openingAmount', 'openingDate', 'exchangeRate', 'rateDate', 'notes'] : ['notes'],
          content: <>
            {automatic && <Stack direction="vertical" gap={3}>
              <AstryxSelectField control={control} name="priceSource" label="Price source" options={[{ value: '', label: 'Choose a price source' }, ...goldPriceSources.map(source => ({ value: source, label: source }))]} onValueChange={() => setValue('goldProduct', '')} />
              <AstryxSelectField control={control} name="goldProduct" label="Gold product" options={[{ value: '', label: 'Choose a gold product' }, ...quotes.map(quote => ({ value: goldProductKey(quote), label: goldProductLabel(quote) })), ...(initial?.goldPricing && productKey === goldProductKey(initial.goldPricing) && !quotes.some(quote => goldProductKey(quote) === productKey) ? [{ value: productKey, label: `${goldProductLabel(initial.goldPricing)} · saved selection` }] : [])]} />
              <AstryxTextField control={control} name="units" label="Units held" inputMode="decimal" description="Units are packages of the selected product, not grams." />
              <Text>Retail purchase estimate: {preview ?? 'Select a product and enter units.'}</Text>
              {selectedQuote && <Text type="supporting">Package price {formatIdr(selectedQuote.sellPrice)} · Quote date {selectedQuote.recordedDate}</Text>}
              <Text type="supporting">Retail purchase estimate — not a buyback value.</Text>
              {!initial && <Text type="supporting">Opening date: {today}. Automatic holdings start today.</Text>}
              {catalogLoading && <Text role="status">Loading gold products…</Text>}
              {catalogError && <Text role="alert">{catalogError} Entered details and saved selection are retained.</Text>}
              {priceSource && <Button label="Retry gold prices" variant="secondary" isDisabled={catalogLoading} onClick={() => setRetry(value => value + 1)} />}
            </Stack>}
            {isInitial && !automatic && <>
              <Stack direction="vertical" gap={3}>
                <CurrencyAmountField control={control} name="openingAmount" label="Opening value (manual estimate)" autoComplete="off" inputMode="decimal" placeholder="0" prefix={currency} className="field" />
                <AstryxDateField control={control} name="openingDate" label="Opening date" className="field" />
              </Stack>
              {!isLedger && currency !== 'IDR' && <Stack direction="vertical" gap={3}>
                <CurrencyAmountField control={control} name="exchangeRate" label={`IDR rate per ${currency}`} inputMode="decimal" placeholder="15000" description="Saved with this valuation; Kinsen does not refresh exchange rates." className="field" />
                <AstryxDateField control={control} name="rateDate" label="Rate date" className="field" />
              </Stack>}
            </>}
            <AstryxTextAreaField control={control} name="notes" label="Notes" isOptional maxLength={1000} rows={3} className="field" />
            <SubmitError>{submitError}</SubmitError>
          </>,
        },
      ]}
      validateStep={async (stepIndex, fields) => {
        if (!await trigger(fields as FieldPath<Values>[])) return false
        if (automatic || !isInitial || stepIndex !== 1) return true
        const values = getValues()
        let amountMinor: number
        try {
          amountMinor = parseAmountToMinorUnits(values.openingAmount, values.nativeCurrency)
        } catch (error) {
          setError('openingAmount', { type: 'validate', message: error instanceof Error ? error.message : 'Enter a valid opening value.' })
          return false
        }
        if (assetBalanceMode(values.type) !== 'LEDGER' && values.nativeCurrency !== 'IDR') {
          try {
            convertMinorUnitsToIdr(amountMinor, values.nativeCurrency, values.exchangeRate.trim())
          } catch (error) {
            setError('exchangeRate', { type: 'validate', message: error instanceof Error ? error.message : 'Enter a valid exchange rate.' })
            return false
          }
        }
        return true
      }}
      onSubmit={onSubmit}
      submitLabel={initial ? 'Save details' : 'Save asset'}
      isSaving={saving}
    />
  )
}

const assetActivitySchema = z.object({
  kind: z.enum(['CREDIT', 'DEBIT', 'CORRECTION']),
  amount: z.string().min(1, 'Enter an amount.'),
  date: dateOnly,
  note: z.string().max(500),
}).superRefine((values, context) => {
  try {
    const amount = parseAmountToMinorUnits(values.amount, 'IDR', values.kind === 'CORRECTION')
    if (values.kind === 'CORRECTION' ? amount === 0 : amount <= 0) context.addIssue({ code: 'custom', path: ['amount'], message: values.kind === 'CORRECTION' ? 'Correction must change the balance.' : 'Amount must be greater than zero.' })
    if (values.kind === 'CORRECTION' && !values.note.trim()) context.addIssue({ code: 'custom', path: ['note'], message: 'Add a reason for this correction.' })
  } catch (error) {
    context.addIssue({ code: 'custom', path: ['amount'], message: error instanceof Error ? error.message : 'Enter a valid amount.' })
  }
})

export function AssetActivityForm({ open, asset, initial, today = localToday(), saving, onClose, onSave }: {
  open: boolean
  asset: AssetAccount
  initial?: AssetEntry | null
  today?: DateOnly
  saving: boolean
  onClose: () => void
  onSave: (entry: AssetEntry) => Promise<void>
}) {
  type Values = z.infer<typeof assetActivitySchema>
  const { control, handleSubmit, reset, trigger } = useForm<Values>({
    resolver: zodResolver(assetActivitySchema),
    defaultValues: { kind: initial?.kind === 'DEBIT' || initial?.kind === 'CORRECTION' ? initial.kind : 'CREDIT', amount: initial ? String(initial.amountMinor) : '', date: initial?.date ?? today, note: initial?.note ?? '' },
  })
  const [submitError, setSubmitError] = useState<string | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    setSubmitError(null)
    reset({ kind: initial?.kind === 'DEBIT' || initial?.kind === 'CORRECTION' ? initial.kind : 'CREDIT', amount: initial ? String(initial.amountMinor) : '', date: initial?.date ?? today, note: initial?.note ?? '' })
  }, [open, initial, today, reset])
  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null)
    try {
      const kind = values.kind
      const entry: AssetEntry = {
        id: initial?.id ?? newId('asset-entry'), assetId: asset.id, date: values.date, kind,
        amountMinor: parseAmountToMinorUnits(values.amount, 'IDR', kind === 'CORRECTION'),
        ...(values.note.trim() ? { note: values.note.trim() } : {}),
      }
      await onSave(entry)
      onClose()
    } catch (error) { setSubmitError(error instanceof Error ? error.message : 'Activity could not be saved.') }
  })
  return <FormWizardDialog
    open={open}
    title={initial ? 'Edit activity' : 'Add cash activity'}
    description={`${asset.name} · corrections keep the original activity in history.`}
    onClose={onClose}
    steps={[
      {
        label: 'Activity',
        fields: ['kind', 'amount', 'date'],
        content: <>
          <Stack direction="vertical" gap={3}>
            <AstryxSelectField control={control} name="kind" label="Activity" className="field" options={[
              { value: 'CREDIT', label: 'Credit / deposit' },
              { value: 'DEBIT', label: 'Debit / withdrawal' },
              { value: 'CORRECTION', label: 'Correction' },
            ]} />
            <CurrencyAmountField control={control} name="amount" label="Amount (IDR)" inputMode="numeric" placeholder="0" prefix="Rp" className="field" />
          </Stack>
          <AstryxDateField control={control} name="date" label="Date" className="field" />
        </>,
      },
      {
        label: 'Note',
        fields: ['note'],
        content: <>
          <AstryxTextAreaField control={control} name="note" label="Note / correction reason" isOptional maxLength={500} rows={2} className="field" />
          <SubmitError>{submitError}</SubmitError>
        </>,
      },
    ]}
    validateStep={(_, fields) => trigger(fields as FieldPath<Values>[])}
    onSubmit={onSubmit}
    submitLabel={initial ? 'Save activity' : 'Record activity'}
    isSaving={saving}
  />
}

export function AssetValuationForm({ open, asset, latest, selectableAssets, latestForAsset, today = localToday(), saving, onClose, onSave }: {
  open: boolean
  asset: AssetAccount
  latest: AssetValuation | null
  selectableAssets?: readonly AssetAccount[]
  latestForAsset?: (assetId: string) => AssetValuation | null
  today?: DateOnly
  saving: boolean
  onClose: () => void
  onSave: (valuation: AssetValuation) => Promise<void>
}) {
  const schema = z.object({ nativeAmount: z.string().min(1, 'Enter the current value.'), asOfDate: dateOnly, exchangeRate: z.string(), rateDate: dateOnly, quantity: z.string().max(40), unitPrice: z.string().max(40), note: z.string().max(500) })
  type Values = z.infer<typeof schema>
  const [selectedAssetId, setSelectedAssetId] = useState(asset.id)
  const currentAsset = selectableAssets?.find((option) => option.id === selectedAssetId) ?? asset
  const defaults: Values = { nativeAmount: '', asOfDate: today, exchangeRate: asset.nativeCurrency === 'IDR' ? '1' : '', rateDate: today, quantity: '', unitPrice: '', note: '' }
  const { control, handleSubmit, reset, watch, trigger, setError, getValues } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults })
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [confirmOlder, setConfirmOlder] = useState(false)
  const nativeAmount = watch('nativeAmount')
  const exchangeRate = watch('exchangeRate')
  const asOfDate = watch('asOfDate')
  const currentLatest = latestForAsset ? latestForAsset(currentAsset.id) : latest
  const older = Boolean(currentLatest && asOfDate && asOfDate < currentLatest.asOfDate)
  const preview = useMemo(() => {
    try {
      if (!nativeAmount) return null
      return convertMinorUnitsToIdr(parseAmountToMinorUnits(nativeAmount, currentAsset.nativeCurrency), currentAsset.nativeCurrency, currentAsset.nativeCurrency === 'IDR' ? '1' : exchangeRate)
    } catch { return null }
  }, [nativeAmount, currentAsset.nativeCurrency, exchangeRate])
  useLayoutEffect(() => {
    if (!open) return
    setSelectedAssetId(asset.id)
    setSubmitError(null)
    setConfirmOlder(false)
    reset({ nativeAmount: '', asOfDate: today, exchangeRate: asset.nativeCurrency === 'IDR' ? '1' : '', rateDate: today, quantity: '', unitPrice: '', note: '' })
  }, [open, asset.id, asset.nativeCurrency, today, reset])
  useLayoutEffect(() => {
    if (!open || !selectableAssets) return
    const selected = selectableAssets.find((option) => option.id === selectedAssetId)
    if (!selected) return
    setSubmitError(null)
    setConfirmOlder(false)
    reset({ nativeAmount: '', asOfDate: today, exchangeRate: selected.nativeCurrency === 'IDR' ? '1' : '', rateDate: today, quantity: '', unitPrice: '', note: '' })
  }, [open, selectedAssetId, today, reset])
  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null)
    if (older && !confirmOlder) return
    try {
      const nativeAmountMinor = parseAmountToMinorUnits(values.nativeAmount, currentAsset.nativeCurrency)
      const rate = currentAsset.nativeCurrency === 'IDR' ? '1' : values.exchangeRate.trim()
      const valueIdr = convertMinorUnitsToIdr(nativeAmountMinor, currentAsset.nativeCurrency, rate)
      const valuation: AssetValuation = {
        id: newId('valuation'), assetId: currentAsset.id, asOfDate: values.asOfDate,
        nativeAmountMinor, nativeCurrency: currentAsset.nativeCurrency, exchangeRate: rate,
        rateDate: currentAsset.nativeCurrency === 'IDR' ? values.asOfDate : values.rateDate,
        valueIdr, source: 'MANUAL', recordedAt: Date.now(),
        ...(values.quantity.trim() ? { quantity: values.quantity.trim() } : {}),
        ...(values.unitPrice.trim() ? { unitPrice: values.unitPrice.trim() } : {}),
        ...(values.note.trim() ? { note: values.note.trim() } : {}),
      }
      await onSave(valuation)
      onClose()
    } catch (error) { setSubmitError(error instanceof Error ? error.message : 'Valuation could not be saved.') }
  })
  const selectionStep = selectableAssets ? [{
    label: 'Asset',
    fields: ['asset'],
    content: <Selector
      label="Asset"
      className="field"
      value={selectedAssetId}
      options={selectableAssets.map((option) => ({ value: option.id, label: `${option.name} · ${option.institution}` }))}
      onChange={setSelectedAssetId}
    />,
  }] : []
  const stepOffset = selectableAssets ? 1 : 0
  return <FormWizardDialog
    open={open}
    title="Update asset value"
    description={selectableAssets ? 'Choose an asset, then enter a manual estimate. Kinsen does not fetch live prices or exchange rates.' : 'Manual estimate only. Kinsen does not fetch live prices or exchange rates.'}
    onClose={onClose}
    steps={[
      ...selectionStep,
      {
        label: 'Value',
        fields: ['nativeAmount', 'asOfDate'],
        content: <Stack direction="vertical" gap={3}>
          <CurrencyAmountField control={control} name="nativeAmount" label={`Native value (${currentAsset.nativeCurrency})`} inputMode="decimal" placeholder="0" className="field" />
          <AstryxDateField control={control} name="asOfDate" label="Valuation date" onValueChange={() => { setConfirmOlder(false); setSubmitError(null) }} className="field" />
        </Stack>,
      },
      {
        label: 'Details',
        fields: ['exchangeRate', 'rateDate', 'quantity', 'unitPrice'],
        content: <>
          {currentAsset.nativeCurrency !== 'IDR' && <Stack direction="vertical" gap={3}>
            <CurrencyAmountField control={control} name="exchangeRate" label={`IDR per ${currentAsset.nativeCurrency}`} inputMode="decimal" placeholder="Exchange rate" className="field" />
            <AstryxDateField control={control} name="rateDate" label="Rate date" className="field" />
          </Stack>}
          <Stack direction="vertical" gap={3}>
            <AstryxTextField control={control} name="quantity" label="Quantity" isOptional inputMode="decimal" placeholder="Exact decimal" maxLength={40} className="field" />
            <CurrencyAmountField control={control} name="unitPrice" label="Unit price" isOptional inputMode="decimal" placeholder="Exact decimal" maxLength={40} className="field" />
          </Stack>
          <p className="valuation-preview">Estimated IDR value <strong>{preview === null ? 'Enter a valid value and rate' : `Rp ${preview.toLocaleString('id-ID')}`}</strong></p>
        </>,
      },
      {
        label: 'Note',
        fields: ['note'],
        content: <>
          {older && <CheckboxInput
            label={`This date is older than the latest valuation on ${currentLatest?.asOfDate}. Add it without replacing the newer record.`}
            value={confirmOlder}
            onChange={(value) => {
              setConfirmOlder(value)
              if (value) setSubmitError(null)
            }}
            className="confirm-older-value"
          />}
          <AstryxTextAreaField control={control} name="note" label="Note" isOptional maxLength={500} rows={2} className="field" />
          <SubmitError>{submitError}</SubmitError>
        </>,
      },
    ]}
    validateStep={async (stepIndex, fields) => {
      if (selectableAssets && stepIndex === 0) return selectableAssets.some((option) => option.id === selectedAssetId)
      if (!await trigger(fields as FieldPath<Values>[])) return false
      const valueStep = stepIndex - stepOffset
      if (valueStep === 0) {
        try {
          parseAmountToMinorUnits(getValues('nativeAmount'), currentAsset.nativeCurrency)
        } catch (error) {
          setError('nativeAmount', { type: 'validate', message: error instanceof Error ? error.message : 'Enter a valid value.' })
          return false
        }
      }
      if (valueStep === 1 && currentAsset.nativeCurrency !== 'IDR') {
        try {
          const amount = parseAmountToMinorUnits(getValues('nativeAmount'), currentAsset.nativeCurrency)
          convertMinorUnitsToIdr(amount, currentAsset.nativeCurrency, getValues('exchangeRate').trim())
        } catch (error) {
          setError('exchangeRate', { type: 'validate', message: error instanceof Error ? error.message : 'Enter a valid exchange rate.' })
          return false
        }
      }
      if (valueStep === 2 && older && !confirmOlder) {
        setSubmitError('Confirm that this older valuation should be added without replacing the newer record.')
        return false
      }
      return true
    }}
    onSubmit={onSubmit}
    submitLabel="Save valuation"
    isSaving={saving}
  />
}

const transferSchema = z.object({ sourceAssetId: z.string().min(1, 'Choose a source account.'), destinationAssetId: z.string().min(1, 'Choose a destination account.'), amount: z.string().min(1, 'Enter an amount.'), date: dateOnly, note: z.string().max(500) }).superRefine((values, context) => {
  if (values.sourceAssetId === values.destinationAssetId) context.addIssue({ code: 'custom', path: ['destinationAssetId'], message: 'Choose a different destination account.' })
  try { if (parseAmountToMinorUnits(values.amount, 'IDR') <= 0) context.addIssue({ code: 'custom', path: ['amount'], message: 'Amount must be greater than zero.' }) }
  catch (error) { context.addIssue({ code: 'custom', path: ['amount'], message: error instanceof Error ? error.message : 'Enter a valid amount.' }) }
})

export function TransferForm({ open, accounts, sourceAssetId, today = localToday(), saving, onClose, onSave }: {
  open: boolean
  accounts: AssetAccount[]
  sourceAssetId?: string
  today?: DateOnly
  saving: boolean
  onClose: () => void
  onSave: (input: { sourceAssetId: string; destinationAssetId: string; amountMinor: number; date: DateOnly; note?: string }) => Promise<void>
}) {
  type Values = z.infer<typeof transferSchema>
  const defaultSourceAssetId = sourceAssetId ?? accounts[0]?.id ?? ''
  const defaults: Values = { sourceAssetId: defaultSourceAssetId, destinationAssetId: accounts.find((asset) => asset.id !== defaultSourceAssetId)?.id ?? '', amount: '', date: today, note: '' }
  const { control, handleSubmit, reset, trigger, getValues } = useForm<Values>({ resolver: zodResolver(transferSchema), defaultValues: defaults })
  const [submitError, setSubmitError] = useState<string | null>(null)
  const accountSnapshot = useRef(accounts)
  accountSnapshot.current = accounts
  useLayoutEffect(() => {
    if (!open) return
    setSubmitError(null)
    const currentAccounts = accountSnapshot.current
    const nextSourceId = sourceAssetId ?? currentAccounts[0]?.id ?? ''
    reset({ sourceAssetId: nextSourceId, destinationAssetId: currentAccounts.find((asset) => asset.id !== nextSourceId)?.id ?? '', amount: '', date: today, note: '' })
  }, [open, sourceAssetId, today, reset])
  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null)
    try {
      await onSave({ sourceAssetId: values.sourceAssetId, destinationAssetId: values.destinationAssetId, amountMinor: parseAmountToMinorUnits(values.amount, 'IDR'), date: values.date, ...(values.note.trim() ? { note: values.note.trim() } : {}) })
      onClose()
    } catch (error) { setSubmitError(error instanceof Error ? error.message : 'Transfer could not be saved.') }
  })
  return <FormWizardDialog
    open={open}
    title="Record transfer"
    description="A tracked-to-tracked transfer creates paired entries and leaves total assets unchanged."
    onClose={onClose}
    steps={[
      {
        label: 'Accounts',
        fields: ['sourceAssetId', 'destinationAssetId'],
        content: <>
          <AstryxSelectField control={control} name="sourceAssetId" label="From" className="field" options={accounts.map((asset) => ({ value: asset.id, label: `${asset.name} · ${asset.institution}` }))} onValueChange={(value) => {
            const destination = getValues('destinationAssetId')
            reset({ sourceAssetId: value, destinationAssetId: destination !== value && accounts.some((account) => account.id === destination) ? destination : accounts.find((account) => account.id !== value)?.id ?? '', amount: '', date: today, note: '' })
            setSubmitError(null)
          }} />
          <AstryxSelectField control={control} name="destinationAssetId" label="To" className="field" options={accounts.map((asset) => ({ value: asset.id, label: `${asset.name} · ${asset.institution}` }))} />
        </>,
      },
      {
        label: 'Transfer details',
        fields: ['amount', 'date', 'note'],
        content: <>
          <Stack direction="vertical" gap={3}>
            <CurrencyAmountField control={control} name="amount" label="Amount" inputMode="numeric" placeholder="0" prefix="Rp" className="field" />
            <AstryxDateField control={control} name="date" label="Date" className="field" />
          </Stack>
          <AstryxTextField control={control} name="note" label="Note" isOptional maxLength={500} className="field" />
          <SubmitError>{submitError}</SubmitError>
        </>,
      },
    ]}
    validateStep={(_, fields) => trigger(fields as FieldPath<Values>[])}
    onSubmit={onSubmit}
    submitLabel="Record transfer"
    isSaving={saving}
  />
}

const BILL_DAY_OPTIONS = Array.from({ length: 31 }, (_, index) => ({ value: String(index + 1), label: `Day ${index + 1}` }))
const liabilitySchema = z.object({ name: z.string().trim().min(1, 'Add a liability name.').max(100), type: z.enum(LIABILITY_TYPES), institution: z.string().trim().min(1, 'Add a bank or provider.').max(100), statementDay: z.string(), dueDay: z.string(), notes: z.string().max(1000), openingAmount: z.string().min(1, 'Enter an opening balance.'), openingDate: dateOnly }).superRefine((values, context) => {
  if (values.type !== 'CREDIT_CARD') return
  if (!values.statementDay) context.addIssue({ code: 'custom', path: ['statementDay'], message: 'Choose the day your statement closes.' })
  if (!values.dueDay) context.addIssue({ code: 'custom', path: ['dueDay'], message: 'Choose the day your bill is due.' })
})

export function LiabilityForm({ open, initial, today = localToday(), saving, onClose, onSave }: {
  open: boolean
  initial?: LiabilityAccount | null
  today?: DateOnly
  saving: boolean
  onClose: () => void
  onSave: (liability: LiabilityAccount, openingEntry?: LiabilityEntry) => Promise<void>
}) {
  type Values = z.infer<typeof liabilitySchema>
  const defaults: Values = { name: initial?.name ?? '', type: initial?.type ?? 'CREDIT_CARD', institution: initial?.institution ?? '', statementDay: initial?.statementDay ? String(initial.statementDay) : '', dueDay: initial?.dueDay ? String(initial.dueDay) : '', notes: initial?.notes ?? '', openingAmount: '0', openingDate: initial?.createdAt ?? today }
  const { control, handleSubmit, reset, trigger, setError, getValues } = useForm<Values>({ resolver: zodResolver(liabilitySchema), defaultValues: defaults })
  const selectedType = useWatch({ control, name: 'type' })
  const [submitError, setSubmitError] = useState<string | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    setSubmitError(null)
    reset({ ...defaults, openingDate: today })
  }, [open, initial, today, reset])
  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null)
    try {
      const liability: LiabilityAccount = {
        id: initial?.id ?? newId('liability'), name: values.name.trim(), type: values.type,
        institution: values.institution.trim(), nativeCurrency: 'IDR', createdAt: initial?.createdAt ?? values.openingDate,
        ...(values.type === 'CREDIT_CARD' ? { statementDay: Number(values.statementDay), dueDay: Number(values.dueDay) } : {}),
        ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
        ...(initial?.archivedAt ? { archivedAt: initial.archivedAt } : {}),
      }
      if (initial) await onSave(liability)
      else await onSave(liability, { id: newId('liability-entry'), liabilityId: liability.id, date: values.openingDate, kind: 'OPENING_BALANCE', amountMinor: parseAmountToMinorUnits(values.openingAmount, 'IDR'), note: 'Opening balance' })
      onClose()
    } catch (error) { setSubmitError(error instanceof Error ? error.message : 'Liability could not be saved.') }
  })
  return <FormWizardDialog
    open={open}
    title={initial ? 'Edit liability details' : 'Add a liability'}
    description="Record outstanding debt so Kinsen can calculate net worth. Balances stay on this device."
    onClose={onClose}
    steps={[
      {
        label: 'Details',
        fields: selectedType === 'CREDIT_CARD' ? ['name', 'type', 'institution', 'statementDay', 'dueDay'] : ['name', 'type', 'institution'],
        content: <>
          <AstryxTextField control={control} name="name" label="Name" maxLength={100} className="field" />
          <Stack direction="vertical" gap={3}>
            <AstryxSelectField control={control} name="type" label="Type" className="field" options={LIABILITY_TYPES.map((type) => ({ value: type, label: liabilityTypeLabels[type] }))} />
            <AstryxTextField control={control} name="institution" label="Bank / provider" maxLength={100} className="field" />
          </Stack>
          {selectedType === 'CREDIT_CARD' && <Stack direction="vertical" gap={3}>
            <AstryxSelectField control={control} name="statementDay" label="Statement date" description="Charges up to this day each month go on the bill." className="field" options={BILL_DAY_OPTIONS} placeholder="Choose a day" />
            <AstryxSelectField control={control} name="dueDay" label="Payment due date" description="The day the bill leaves your account. Short months use their last day." className="field" options={BILL_DAY_OPTIONS} placeholder="Choose a day" />
          </Stack>}
        </>,
      },
      {
        label: initial ? 'Notes' : 'Opening balance',
        fields: initial ? ['notes'] : ['openingAmount', 'openingDate', 'notes'],
        content: <>
          {!initial && <Stack direction="vertical" gap={3}>
            <CurrencyAmountField control={control} name="openingAmount" label="Opening balance (IDR)" inputMode="numeric" placeholder="0" prefix="Rp" className="field" />
            <AstryxDateField control={control} name="openingDate" label="As-of date" className="field" />
          </Stack>}
          <AstryxTextAreaField control={control} name="notes" label="Notes" isOptional maxLength={1000} rows={2} className="field" />
          <SubmitError>{submitError}</SubmitError>
        </>,
      },
    ]}
    validateStep={async (stepIndex, fields) => {
      if (!await trigger(fields as FieldPath<Values>[])) return false
      if (initial || stepIndex !== 1) return true
      try {
        parseAmountToMinorUnits(getValues('openingAmount'), 'IDR')
        return true
      } catch (error) {
        setError('openingAmount', { type: 'validate', message: error instanceof Error ? error.message : 'Enter a valid opening balance.' })
        return false
      }
    }}
    onSubmit={onSubmit}
    submitLabel={initial ? 'Save details' : 'Save liability'}
    isSaving={saving}
  />
}

const liabilityActivitySchema = z.object({ kind: z.enum(['CHARGE', 'INTEREST_OR_FEE', 'CORRECTION']), amount: z.string().min(1, 'Enter an amount.'), date: dateOnly, note: z.string().max(500) }).superRefine((values, context) => {
  try {
    const amount = parseAmountToMinorUnits(values.amount, 'IDR', values.kind === 'CORRECTION')
    if (values.kind === 'CORRECTION' ? amount === 0 : amount <= 0) context.addIssue({ code: 'custom', path: ['amount'], message: values.kind === 'CORRECTION' ? 'Correction must change the balance.' : 'Amount must be greater than zero.' })
    if (values.kind === 'CORRECTION' && !values.note.trim()) context.addIssue({ code: 'custom', path: ['note'], message: 'Add a reason for this correction.' })
  } catch (error) { context.addIssue({ code: 'custom', path: ['amount'], message: error instanceof Error ? error.message : 'Enter a valid amount.' }) }
})

export function LiabilityActivityForm({ open, liability, initial, today = localToday(), saving, onClose, onSave }: {
  open: boolean
  liability: LiabilityAccount
  initial?: LiabilityEntry | null
  today?: DateOnly
  saving: boolean
  onClose: () => void
  onSave: (entry: LiabilityEntry) => Promise<void>
}) {
  type Values = z.infer<typeof liabilityActivitySchema>
  const activityKind = initial?.kind === 'INTEREST_OR_FEE' || initial?.kind === 'CORRECTION' ? initial.kind : 'CHARGE'
  const defaults: Values = { kind: activityKind, amount: initial ? String(initial.amountMinor) : '', date: initial?.date ?? today, note: initial?.note ?? '' }
  const { control, handleSubmit, reset, trigger } = useForm<Values>({ resolver: zodResolver(liabilityActivitySchema), defaultValues: defaults })
  const [submitError, setSubmitError] = useState<string | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    setSubmitError(null)
    reset({ ...defaults, date: initial?.date ?? today })
  }, [open, initial, today, reset])
  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null)
    try {
      const entry: LiabilityEntry = { id: initial?.id ?? newId('liability-entry'), liabilityId: liability.id, date: values.date, kind: values.kind, amountMinor: parseAmountToMinorUnits(values.amount, 'IDR', values.kind === 'CORRECTION'), ...(values.note.trim() ? { note: values.note.trim() } : {}) }
      await onSave(entry)
      onClose()
    } catch (error) { setSubmitError(error instanceof Error ? error.message : 'Liability activity could not be saved.') }
  })
  return <FormWizardDialog
    open={open}
    title={initial ? 'Edit liability activity' : 'Record liability change'}
    description={`${liability.name} · payments are recorded separately from budget expenses.`}
    onClose={onClose}
    steps={[
      {
        label: 'Change',
        fields: ['kind', 'amount', 'date'],
        content: <>
          <Stack direction="vertical" gap={3}>
            <AstryxSelectField control={control} name="kind" label="Change type" className="field" options={[
              { value: 'CHARGE', label: 'New charge' },
              { value: 'INTEREST_OR_FEE', label: 'Interest / fee' },
              { value: 'CORRECTION', label: 'Correction' },
            ]} />
            <CurrencyAmountField control={control} name="amount" label="Amount (IDR)" inputMode="numeric" placeholder="0" prefix="Rp" className="field" />
          </Stack>
          <AstryxDateField control={control} name="date" label="Date" className="field" />
        </>,
      },
      {
        label: 'Note',
        fields: ['note'],
        content: <>
          <AstryxTextAreaField control={control} name="note" label="Note / correction reason" maxLength={500} rows={2} className="field" />
          <SubmitError>{submitError}</SubmitError>
        </>,
      },
    ]}
    validateStep={(_, fields) => trigger(fields as FieldPath<Values>[])}
    onSubmit={onSubmit}
    submitLabel="Save balance change"
    isSaving={saving}
  />
}

export function LiabilityPaymentForm({ open, liability, accounts, assetBalances, maxLiabilityBalance, today = localToday(), saving, onClose, onSave }: {
  open: boolean
  liability: LiabilityAccount
  accounts: AssetAccount[]
  assetBalances: Record<string, number>
  maxLiabilityBalance: number
  today?: DateOnly
  saving: boolean
  onClose: () => void
  onSave: (input: { assetId: string; amountMinor: number; date: DateOnly; note?: string }) => Promise<void>
}) {
  const schema = z.object({
    assetId: z.string().min(1, 'Choose a payment account.'),
    amount: z.string().min(1, 'Enter an amount.'),
    date: dateOnly,
    note: z.string().max(500),
  }).superRefine((values, context) => {
    try {
      const amount = parseAmountToMinorUnits(values.amount, 'IDR')
      if (amount <= 0) context.addIssue({ code: 'custom', path: ['amount'], message: 'Payment must be greater than zero.' })
      const maximum = Math.min(maxLiabilityBalance, assetBalances[values.assetId] ?? 0)
      if (amount > maximum) context.addIssue({ code: 'custom', path: ['amount'], message: `Payment cannot exceed the available ${maximum.toLocaleString('id-ID')} rupiah.` })
    } catch (error) {
      context.addIssue({ code: 'custom', path: ['amount'], message: error instanceof Error ? error.message : 'Enter a valid payment.' })
    }
  })
  type Values = z.infer<typeof schema>
  const defaults: Values = { assetId: accounts[0]?.id ?? '', amount: '', date: today, note: '' }
  const { control, handleSubmit, reset, watch, trigger } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults })
  const [submitError, setSubmitError] = useState<string | null>(null)
  const selectedAssetId = watch('assetId')
  const available = Math.min(maxLiabilityBalance, assetBalances[selectedAssetId] ?? 0)
  const accountSnapshot = useRef(accounts)
  accountSnapshot.current = accounts
  useLayoutEffect(() => {
    if (!open) return
    setSubmitError(null)
    reset({ assetId: accountSnapshot.current[0]?.id ?? '', amount: '', date: today, note: '' })
  }, [open, liability.id, today, reset])
  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null)
    try {
      await onSave({ assetId: values.assetId, amountMinor: parseAmountToMinorUnits(values.amount, 'IDR'), date: values.date, ...(values.note.trim() ? { note: values.note.trim() } : {}) })
      onClose()
    } catch (error) { setSubmitError(error instanceof Error ? error.message : 'Payment could not be saved.') }
  })
  return <FormWizardDialog
    open={open}
    title="Record liability payment"
    description="This settles debt and reduces cash. It does not create another budget expense."
    onClose={onClose}
    steps={[
      {
        label: 'Account',
        fields: ['assetId'],
        content: <AstryxSelectField
          control={control}
          name="assetId"
          label="Paid from"
          className="field"
          options={accounts.map((asset) => ({ value: asset.id, label: `${asset.name} · ${asset.institution}` }))}
          description={`Available to settle: Rp ${available.toLocaleString('id-ID')}`}
          onValueChange={(assetId) => {
            reset({ assetId, amount: '', date: today, note: '' })
            setSubmitError(null)
          }}
        />,
      },
      {
        label: 'Payment',
        fields: ['amount', 'date', 'note'],
        content: <>
          <Stack direction="vertical" gap={3}>
            <CurrencyAmountField control={control} name="amount" label="Amount (IDR)" inputMode="numeric" placeholder="0" prefix="Rp" className="field" />
            <AstryxDateField control={control} name="date" label="Date" className="field" />
          </Stack>
          <AstryxTextField control={control} name="note" label="Note" isOptional maxLength={500} className="field" />
          <SubmitError>{submitError}</SubmitError>
        </>,
      },
    ]}
    validateStep={(_, fields) => trigger(fields as FieldPath<Values>[])}
    onSubmit={onSubmit}
    submitLabel="Record payment"
    isSaving={saving}
  />
}
