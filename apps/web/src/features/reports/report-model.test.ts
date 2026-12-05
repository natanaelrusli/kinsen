import { calculateOverview, createSampleSnapshot, type DateOnly } from '@kinsen/budget-domain'
import { describe, expect, it } from 'vitest'
import { buildCategoriesCsv, buildTransactionsCsv, escapeCsvCell, toCsv } from '../export/export-csv'
import { resolveWindow } from '../export/export-data'
import { buildReportView, customWindow } from './report-model'

const today = '2026-10-08' as DateOnly
const snapshot = createSampleSnapshot(today)
const overview = calculateOverview(snapshot, today)

describe('report model', () => {
  it('totals match the transactions and the category rows add up to the total', () => {
    const view = buildReportView(overview, resolveWindow('ALL', snapshot, today))
    expect(view.totalSpent).toBe(snapshot.transactions.reduce((sum, item) => sum + item.amount, 0))
    expect(view.count).toBe(snapshot.transactions.length)
    expect(view.categories.reduce((sum, row) => sum + row.spent, 0)).toBe(view.totalSpent)
    expect(view.daily.reduce((sum, point) => sum + point.amount, 0)).toBe(view.totalSpent)
    expect(view.categories.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1)
  })

  it('fills every day of a bounded range and averages over the full span', () => {
    const view = buildReportView(overview, customWindow('2026-10-01' as DateOnly, '2026-10-10' as DateOnly))
    expect(view.days).toBe(10)
    expect(view.daily).toHaveLength(10)
    expect(view.dailyAverage).toBe(Math.round(view.totalSpent / 10))
  })

  it('compares against the preceding window of equal length', () => {
    const window = customWindow('2026-10-04' as DateOnly, '2026-10-08' as DateOnly)
    const view = buildReportView(overview, window)
    const previous = snapshot.transactions.filter((item) => item.date >= '2026-09-29' && item.date <= '2026-10-03').reduce((sum, item) => sum + item.amount, 0)
    expect(view.comparison?.previousSpent).toBe(previous)
    expect(view.comparison?.delta).toBe(view.totalSpent - previous)
  })

  it('has no comparison for all time and handles an empty range', () => {
    expect(buildReportView(overview, resolveWindow('ALL', snapshot, today)).comparison).toBeNull()
    const empty = buildReportView(overview, customWindow('2020-01-01' as DateOnly, '2020-01-07' as DateOnly))
    expect(empty.totalSpent).toBe(0)
    expect(empty.topCategory).toBeNull()
    expect(empty.top).toEqual([])
  })

  it('swaps a reversed custom range', () => {
    expect(customWindow('2026-10-08' as DateOnly, '2026-10-01' as DateOnly).from).toBe('2026-10-01')
  })

  it('limits the largest expenses, biggest first', () => {
    const view = buildReportView(overview, resolveWindow('ALL', snapshot, today), 3)
    expect(view.top.length).toBeLessThanOrEqual(3)
    expect(view.top.map((item) => item.amount)).toEqual([...view.top.map((item) => item.amount)].sort((a, b) => b - a))
  })
})

describe('CSV export', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(escapeCsvCell('a,b')).toBe('"a,b"')
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""')
    expect(escapeCsvCell('line\nbreak')).toBe('"line\nbreak"')
    expect(escapeCsvCell(1250000)).toBe('1250000')
  })

  it('neutralises formula injection in text but not in negative numbers', () => {
    expect(escapeCsvCell('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(escapeCsvCell('@cmd')).toBe("'@cmd")
    expect(escapeCsvCell(-5)).toBe('-5')
  })

  it('starts with a BOM and uses CRLF', () => {
    const text = toCsv([['a', 'b'], [1, 2]])
    expect(text.startsWith('﻿')).toBe(true)
    expect(text).toContain('a,b\r\n1,2\r\n')
  })

  it('exports one row per transaction plus a header, amounts as plain integers', () => {
    const text = buildTransactionsCsv(snapshot, resolveWindow('ALL', snapshot, today))
    expect(text.startsWith('\uFEFFDate,Time')).toBe(true)
    const lines = text.slice(1).trim().split('\r\n')
    expect(lines).toHaveLength(snapshot.transactions.length + 1)
    expect(lines[0]).toBe('Date,Time,Description,Category,Amount (IDR)')
    expect(lines[1]!.split(',').at(-1)).toMatch(/^\d+$/)
  })

  it('exports the category summary', () => {
    const view = buildReportView(overview, resolveWindow('ALL', snapshot, today))
    expect(buildCategoriesCsv(view).trim().split('\r\n')).toHaveLength(view.categories.length + 1)
  })

  it('keeps commitment payments apart from everyday spending when separate', () => {
    const planned = { ...snapshot, transactions: [
      ...snapshot.transactions.filter((item) => !item.plannedExpenseId),
      { ...snapshot.transactions[0]!, id: 'rent', amount: 100_000, categoryId: snapshot.plannedExpenses[0]!.categoryId, plannedExpenseId: snapshot.plannedExpenses[0]!.id, plannedOccurrenceDate: snapshot.plannedExpenses[0]!.dueDate },
    ] }
    const data = calculateOverview(planned, today)
    const window = resolveWindow('ALL', planned, today)
    const mixed = buildReportView(data, window, 10, 'mixed')
    const separate = buildReportView(data, window, 10, 'separate')
    expect(separate.commitmentSpent).toBe(100_000)
    expect(separate.totalSpent).toBe(mixed.totalSpent - 100_000)
    expect(separate.categories.reduce((sum, row) => sum + row.spent, 0)).toBe(separate.totalSpent)
    expect(separate.daily.reduce((sum, point) => sum + point.amount + point.commitment, 0)).toBe(mixed.totalSpent)
    expect(separate.top.some((item) => item.id === 'rent')).toBe(false)
    expect(mixed.top.some((item) => item.id === 'rent')).toBe(true)
  })
})
