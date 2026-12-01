import type { BudgetSnapshot } from '@kinsen/budget-domain'
import { transactionsInWindow, type DateWindow } from './export-data'
import type { ReportView } from '../reports/report-model'

type Cell = string | number

/** Quotes a cell when it holds a delimiter, quote or newline, and neutralises spreadsheet formulas. */
export function escapeCsvCell(value: Cell): string {
  let text = String(value)
  // A leading = + - @ would be run as a formula by Excel; text descriptions are user-entered.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** UTF-8 with a BOM so Excel detects the encoding; CRLF line endings per RFC 4180. */
export function toCsv(rows: Cell[][]): string {
  return `﻿${rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}\r\n`
}

export function csvBlob(text: string): Blob {
  return new Blob([text], { type: 'text/csv;charset=utf-8' })
}

function timeOf(timestamp?: number): string {
  if (timestamp == null) return ''
  const date = new Date(timestamp)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function buildTransactionsCsv(snapshot: BudgetSnapshot, window: DateWindow): string {
  const names = new Map(snapshot.categories.map((category) => [category.id, category.name]))
  return toCsv([
    ['Date', 'Time', 'Description', 'Category', 'Amount (IDR)'],
    ...transactionsInWindow(snapshot, window).map((item) => [item.date, timeOf(item.createdAt), item.description, names.get(item.categoryId) ?? 'Uncategorized', item.amount]),
  ])
}

export function buildCategoriesCsv(view: ReportView): string {
  return toCsv([
    ['Category', 'Allocation (IDR)', 'Spent (IDR)', 'Share of spending (%)'],
    ...view.categories.map((row) => [row.name, row.allocation, row.spent, Math.round(row.share * 1000) / 10]),
  ])
}
