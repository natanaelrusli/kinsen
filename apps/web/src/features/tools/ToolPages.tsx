import { useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Grid } from '@astryxdesign/core/Grid'
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { Stack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { formatIdr } from '../../shared/format/money'
import { PageHeader } from '../../shared/components/Primitives'
import { Table } from '@astryxdesign/core/Table'
import type { TableColumn } from '@astryxdesign/core/Table'
import { installmentPlan, installmentTenors, loanPayment, savingsPerMonth, splitBill } from './tools-math'

type NumberFieldProps = { label: string; value: number; onChange: (value: number) => void; step?: number; isIntegerOnly?: boolean }

function Field({ label, value, onChange, step = 1, isIntegerOnly = true }: NumberFieldProps) {
  return <NumberInput label={label} value={value} onChange={(next) => onChange(Number.isFinite(next) ? Math.max(0, next) : 0)} min={0} step={step} isIntegerOnly={isIntegerOnly} />
}

function Result({ rows }: { rows: [string, string][] }) {
  return (
    <Card>
      <MetadataList columns="multi">
        {rows.map(([label, value]) => <MetadataListItem key={label} label={label}><Text weight="semibold" hasTabularNumbers>{value}</Text></MetadataListItem>)}
      </MetadataList>
    </Card>
  )
}

export function SplitBillPage() {
  const [total, setTotal] = useState(0)
  const [people, setPeople] = useState(2)
  const [extra, setExtra] = useState(0)
  const result = splitBill(total, people, extra)
  return (
    <Stack gap={6}>
      <PageHeader eyebrow="APPS" title="Split bill" description="Divide a shared bill, including tax or service charge, evenly between friends." />
      <Grid columns={{ minWidth: 220, max: 3 }} gap={3}>
        <Field label="Bill total (Rp)" value={total} onChange={setTotal} />
        <Field label="People" value={people} onChange={setPeople} />
        <Field label="Tax / service (%)" value={extra} onChange={setExtra} step={0.5} isIntegerOnly={false} />
      </Grid>
      <Result rows={[['Grand total', formatIdr(result.grand)], ['Each person pays', formatIdr(result.perPerson)]]} />
    </Stack>
  )
}

export function LoanCalculatorPage() {
  const [principal, setPrincipal] = useState(0)
  const [rate, setRate] = useState(0)
  const [months, setMonths] = useState(12)
  const result = loanPayment(principal, rate, months)
  return (
    <Stack gap={6}>
      <PageHeader eyebrow="APPS" title="Loan & installment calculator" description="Estimate the monthly payment and total interest of a fixed-rate loan or installment plan." />
      <Grid columns={{ minWidth: 220, max: 3 }} gap={3}>
        <Field label="Amount borrowed (Rp)" value={principal} onChange={setPrincipal} />
        <Field label="Interest per year (%)" value={rate} onChange={setRate} step={0.1} isIntegerOnly={false} />
        <Field label="Tenor (months)" value={months} onChange={setMonths} />
      </Grid>
      <Result rows={[['Monthly payment', formatIdr(result.monthly)], ['Total paid', formatIdr(result.total)], ['Total interest', formatIdr(result.interest)]]} />
    </Stack>
  )
}

export function SavingsGoalPage() {
  const [target, setTarget] = useState(0)
  const [saved, setSaved] = useState(0)
  const [months, setMonths] = useState(12)
  const result = savingsPerMonth(target, saved, months)
  return (
    <Stack gap={6}>
      <PageHeader eyebrow="APPS" title="Savings goal" description="How much to set aside each month to reach a target by a date." />
      <Grid columns={{ minWidth: 220, max: 3 }} gap={3}>
        <Field label="Target (Rp)" value={target} onChange={setTarget} />
        <Field label="Already saved (Rp)" value={saved} onChange={setSaved} />
        <Field label="Months to go" value={months} onChange={setMonths} />
      </Grid>
      <Result rows={[['Still needed', formatIdr(result.remaining)], ['Save each month', formatIdr(result.monthly)]]} />
    </Stack>
  )
}

/** Indicative, unofficial ranges (flat % per year = monthly flat x 12). Not any bank's current offer. */
const ratePresets = [
  { label: 'Credit card 0% promo', rate: 0, fee: 50_000, hint: '0% interest, admin fee about Rp35–75k per transaction' },
  { label: 'Credit card installment', rate: 12, fee: 0, hint: 'about 0–1,5% flat per month (0–18% a year)' },
  { label: 'KTA / personal loan', rate: 12, fee: 0, hint: 'about 0,9–1,5% flat per month (11–18% a year)' },
] as const

type TenorRow = { id: string; months: number } & ReturnType<typeof installmentPlan>

export function InstallmentSimulationPage() {
  const [price, setPrice] = useState(0)
  const [dp, setDp] = useState(0)
  const [rate, setRate] = useState(0)
  const [fee, setFee] = useState(0)
  const rows: TenorRow[] = installmentTenors.map((months) => ({ id: String(months), months, ...installmentPlan(price, Math.min(dp, 100), rate, fee, months) }))
  const columns: TableColumn<TenorRow>[] = [
    { key: 'months', header: 'Tenor', renderCell: (row) => `${row.months} months` },
    { key: 'monthly', header: 'Per month', renderCell: (row) => formatIdr(row.monthly) },
    { key: 'total', header: 'Total paid', renderCell: (row) => formatIdr(row.total) },
    { key: 'extra', header: 'Extra cost', renderCell: (row) => formatIdr(row.extra) },
  ]
  return (
    <Stack gap={6}>
      <PageHeader eyebrow="APPS" title="Simulasi cicilan" description="Compare monthly installments across tenors for a purchase, with down payment, flat interest and admin fee." />
      <Grid columns={{ minWidth: 220, max: 4 }} gap={3}>
        <Field label="Price (Rp)" value={price} onChange={setPrice} />
        <Field label="Down payment (%)" value={dp} onChange={setDp} step={5} isIntegerOnly={false} />
        <Field label="Flat interest per year (%)" value={rate} onChange={setRate} step={0.5} isIntegerOnly={false} />
        <Field label="Admin fee, one-time (Rp)" value={fee} onChange={setFee} />
      </Grid>
      <Stack gap={2}>
        <Stack direction="horizontal" gap={2} wrap="wrap">
          {ratePresets.map((preset) => <Button key={preset.label} label={preset.label} variant="secondary" type="button" onClick={() => { setRate(preset.rate); setFee(preset.fee) }} />)}
        </Stack>
        <Text>Typical ranges, not any bank's current offer. {ratePresets.map((preset) => `${preset.label}: ${preset.hint}.`).join(' ')} Ask the bank for a written simulation.</Text>
      </Stack>
      <Table<TenorRow> data={rows} columns={columns} idKey="id" density="compact" dividers="rows" />
    </Stack>
  )
}
