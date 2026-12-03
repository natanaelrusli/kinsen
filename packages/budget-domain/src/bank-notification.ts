import { compareDates, parseDateOnly } from './date-only.js'
import { formatDateOnly } from './date.js'
import type { DateOnly } from './model.js'

export interface ParsedBankNotification {
  /** Whole rupiah, or null when no amount could be found confidently. */
  amount: number | null
  /** YYYY-MM-DD, or null when no date was found. */
  date: DateOnly | null
  /** Merchant / counterparty / note, trimmed, max 100 chars; or null. */
  description: string | null
}

const MAX_TEXT = 5000
const MAX_LINE = 300
const MAX_AMOUNT = 1_000_000_000_000
const MAX_DESCRIPTION = 100

const MONTHS: Record<string, number> = {
  jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2, pebruari: 2, mar: 3, maret: 3, march: 3,
  apr: 4, april: 4, mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7,
  agu: 8, agt: 8, agus: 8, agustus: 8, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  okt: 10, oct: 10, oktober: 10, october: 10, nov: 11, nop: 11, november: 11, des: 12, dec: 12, desember: 12, december: 12,
}

const AMOUNT_PATTERN = /(?:\bRp\.?|\bIDR)[ \t]{0,3}(\d[\d.,]{0,24})/gi
// Balances and other non-payment amounts (limits, rewards, minimums) are never the expense.
const BALANCE_LABEL =
  /saldo|(?<!statement )balance|sisa|available|tersedia|limit|plafon|plafond|cashback|diskon|discount|voucher|\bpoin\b|\bpoints?\b|reward|minimum|minimal|\bmin\b|cicilan|batas|maksimum|\bmaks\b|\bmax\b|harian|pagu/i
// Strong non-payment words: never hidden by the merchant-marker rule.
const STRONG_NONPAY = /cashback|diskon|discount|voucher|reward|minimum|minimal|\bmin\b|cicilan|batas|plafon|plafond|limit|maksimum/i
const MERCHANT_MARKER = /\bdi\b|\bat\b|merchant:/i
const NONPAY_WORDS = 'biaya|admin|fee|charge|saldo|balance|sisa|limit|plafon|plafond|cashback|diskon|discount|voucher|poin|points?|reward|minimum|minimal|min|cicilan|tersedia|available|batas|maksimum|maks|max|harian|pagu'
const FEE_LABEL = /biaya|admin|\bfee\b|charge(?!d)|\bpajak\b|\btax\b|\bpph\b|\bppn\b/i
const PREFERRED_LABEL = /nominal|amount|jumlah|(?<!sub)total|statement balance|transaksi|transaction|debit|pembayaran|payment|transfer|belanja|tagihan|pembelian|purchase|spent|dibayar|\bpaid\b|\btarik/i

/** Parse "25.000", "25,000.00", "1.250.000,00", "25000" into whole rupiah. */
function parseNumber(raw: string): number | null {
  const s = raw.replace(/[.,]+$/, '')
  if (!/^\d[\d.,]*$/.test(s)) return null
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',')
  let whole: string, fraction = ''
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalAt = Math.max(lastDot, lastComma), thousandsSep = lastDot > lastComma ? ',' : '.'
    whole = s.slice(0, decimalAt); fraction = s.slice(decimalAt + 1)
    if (whole.includes(lastDot > lastComma ? '.' : ',')) return null
    whole = whole.split(thousandsSep).join('')
    if (!/^\d{2}$/.test(fraction)) return null
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ','
    const parts = s.split(sep)
    const tail = parts[parts.length - 1] ?? ''
    if (parts.length > 2 || tail.length === 3) {
      // thousands separators only
      if (!parts.slice(1).every((p) => p.length === 3) || (parts[0] ?? '').length > 3) return null
      whole = parts.join('')
    } else if (tail.length === 2) {
      whole = parts[0] ?? ''; fraction = tail
    } else return null
  } else whole = s
  if (!/^\d+$/.test(whole)) return null
  let value = Number(whole)
  if (fraction.length > 0 && Number(`0.${fraction}`) >= 0.5) value += 1
  return Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT ? value : null
}

function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/).map((line) => line.slice(0, MAX_LINE))
}

const AMOUNT_ANYWHERE = /(?:\bRp\.?|\bIDR)[ \t]{0,3}\d/i
const TRAILING_LABEL = new RegExp(`^[ \\t]*[(-]?[ \\t]*(?:${NONPAY_WORDS})(?![A-Za-z])`, 'i')
// A label word followed by at most two plain words and then another amount belongs to that next amount.
const LABEL_ONLY_GAP = new RegExp(
  `^[\\s:()\\-.,]*(?:(?:${NONPAY_WORDS}|akhir)(?![A-Za-z])[\\s:()\\-.,]*)+(?:(?!(?:nominal|amount|jumlah|total|transfer|transaksi|pembayaran|payment|pembelian|purchase|belanja|dibayar|paid|spent|tarik|bayar|dan|and)\\b)[A-Za-z]+[\\s:()\\-.,]*){0,2}$`,
  'i',
)
const FEE_COMPOUND = /(?:biaya|fee|admin)(?:[ \t]+(?!dan\b|and\b)[A-Za-z]+){0,2}[ \t]*:?[ \t]*$/i
const SHORTHAND = /^[ \t]*(?:juta|jt|ribu|rb|k|m)(?![A-Za-z])/i
const BARE_LABEL = /^[A-Za-z ]{1,40}:?$/
const hasAmount = (line: string) => AMOUNT_ANYWHERE.test(line)

function lastIndexOfMatch(pattern: RegExp, text: string): number {
  let last = -1
  for (const m of text.matchAll(new RegExp(pattern.source, 'gi'))) last = m.index ?? last
  return last
}

function lastBoundary(w: string): number {
  let best = Math.max(w.lastIndexOf(';'), w.lastIndexOf('('), w.lastIndexOf(')'))
  for (let i = w.indexOf('. '); i >= 0; i = w.indexOf('. ', i + 1)) {
    if (!/(?:^|[^A-Za-z])(?:min|no|rp|idr|tgl|jl|pt|cv|dr)$/i.test(w.slice(Math.max(0, i - 4), i))) best = Math.max(best, i)
  }
  return best
}

/** Balance-type words anywhere in the sentence win; fee compounds and the nearest label decide the rest. */
function classify(segment: string): 'preferred' | 'plain' | 'fee' | 'balance' {
  if (BALANCE_LABEL.test(segment)) return 'balance'
  const narrow = segment.slice(-40)
  if (FEE_COMPOUND.test(narrow)) return 'fee'
  const fee = lastIndexOfMatch(FEE_LABEL, narrow), preferred = lastIndexOfMatch(PREFERRED_LABEL, narrow)
  if (fee < 0 && preferred < 0) return 'plain'
  return fee > preferred ? 'fee' : 'preferred'
}

function findAmount(lines: string[]): number | null {
  type Candidate = { value: number; kind: 'preferred' | 'plain' | 'fee' | 'balance' }
  const candidates: Candidate[] = []
  let previous = ''
  for (const line of lines) {
    AMOUNT_PATTERN.lastIndex = 0
    let lastEnd = 0
    for (const match of line.matchAll(AMOUNT_PATTERN)) {
      const value = parseNumber(match[1] ?? '')
      if (value === null) { lastEnd = (match.index ?? 0) + match[0].length; continue }
      const index = match.index ?? 0
      if (SHORTHAND.test(line.slice(index + match[0].length))) { lastEnd = index + match[0].length; continue }
      // Only the sentence directly before this amount counts: stop at the previous amount and at boundaries.
      const start = Math.max(0, index - 120, lastEnd)
      let segment = line.slice(start, index)
      const boundary = lastBoundary(segment)
      if (boundary >= 0) segment = segment.slice(boundary + 1)
      // Words after a purchase-location marker ("di Toko Saldo Jaya") are merchant text, not labels.
      const marker = MERCHANT_MARKER.exec(segment)
      if (marker && !STRONG_NONPAY.test(segment.slice(marker.index))) segment = segment.slice(0, marker.index)
      lastEnd = index + match[0].length
      // A label alone on the previous line ("Nominal" / "Saldo") also counts when the amount starts its line.
      const context = line.slice(0, index).trim() === '' && BARE_LABEL.test(previous) ? previous : segment
      let kind = classify(context)
      if (kind === 'plain') {
        // A fee/balance word right after the amount ("Rp 2.500 biaya admin") demotes it.
        const rest = line.slice(index + match[0].length)
        const next = rest.search(AMOUNT_ANYWHERE)
        const gap = rest.slice(0, next >= 0 ? next : 25).slice(0, 25)
        // When the gap holds only label words, they belong to the NEXT amount.
        const m = next >= 0 && LABEL_ONLY_GAP.test(rest.slice(0, next)) ? null : TRAILING_LABEL.exec(gap)
        if (m) kind = BALANCE_LABEL.test(m[0]) ? 'balance' : 'fee'
      }
      candidates.push({ value, kind })
    }
    if (line.trim() !== '') previous = hasAmount(line) ? '' : line.trim()
  }
  const preferred = candidates.find((c) => c.kind === 'preferred')
  if (preferred) return preferred.value
  const plain = candidates.filter((c) => c.kind === 'plain')
  if (plain.length === 0) return null
  // Several unlabelled amounts after a labelled non-payment amount is too ambiguous to guess.
  if (plain.length > 1 && candidates[0]?.kind !== 'plain') return null
  return plain[0]?.value ?? null
}

function toDate(day: number, month: number, yearRaw: string): DateOnly | null {
  const year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw)
  if (year < 2000 || month < 1 || month > 12 || day < 1) return null
  try { return formatDateOnly(year, month, day) } catch { return null }
}

function findDate(text: string, today: DateOnly): DateOnly | null {
  const found: { index: number; date: DateOnly }[] = []
  const numeric = /(?<!\d)(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(?![\d/-])/g
  const iso = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g
  const named = /(?<!\d)(\d{1,2})[ \t-]{1,2}([A-Za-z]{3,9})\.?[ \t,-]{1,3}(\d{4}|\d{2})(?![.,]?\d)/g
  for (const m of text.matchAll(numeric)) {
    const date = toDate(Number(m[1]), Number(m[2]), m[3] ?? '')
    if (date) found.push({ index: m.index ?? 0, date })
  }
  for (const m of text.matchAll(iso)) {
    const date = toDate(Number(m[3]), Number(m[2]), m[1] ?? '')
    if (date) found.push({ index: m.index ?? 0, date })
  }
  for (const m of text.matchAll(named)) {
    const month = MONTHS[(m[2] ?? '').toLowerCase()]
    if (!month) continue
    const date = toDate(Number(m[1]), month, m[3] ?? '')
    if (date) found.push({ index: m.index ?? 0, date })
  }
  found.sort((a, b) => a.index - b.index)
  for (const { date } of found) {
    try { if (compareDates(date, today) <= 0) return date } catch { /* invalid today */ }
  }
  return null
}

// Label rules in rough priority order. `colon` labels need a ':' (or '-') to avoid matching ordinary prose.
const COLON_LABELS = ['merchant', 'tujuan', 'kepada', 'penerima', 'ke', 'berita', 'keterangan', 'toko', 'lokasi']
const PHRASE_LABELS = /(?:^|[^A-Za-z])(?:pembayaran ke|transaksi di|qris(?: payment| pembayaran)? (?:to|ke)|transfer ke)[ \t]+(\S.*)$/i
// Mid-line phrasing: "<amount or date/time> ke|di <merchant>".
const MIDLINE =
  /(?:(?:Rp\.?|IDR)[ \t]?\d[\d.,]*|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}(?:[ \t]+\d{1,2}:\d{2}(?::\d{2})?)?(?:[ \t]+WIB)?)[ \t]+(?:ke|di|to)[ \t]+(\S.*)$/i
const STOP_WORDS =
  /[ \t]+(?:(?:biaya|admin|saldo|fee|balance|sisa|cashback|diskon|discount|voucher|poin|point|reward|limit|tersedia|available|minimum)(?=(?:[ \t]+(?:admin|biaya|fee|akhir))*[ \t:]*(?:rp|idr|\d))|pada|tgl|tanggal|sebesar|senilai|dengan|berhasil|successful|completed|on|at|rp\.?[ \t]?\d|idr[ \t]?\d)(?![A-Za-z]).*$/i
const GENERIC_ACCOUNT = /^(?:(?:your|my)[ \t]+)?(?:account|rekening|rek|akun)(?:[ \t]+(?:number|no\.?|nomor|anda|saya|tabungan|savings))*[ \t\d*xX-]*$/i

function cleanValue(raw: string, explicit = false): string | null {
  let value = raw
    .replace(/^(?:rekening|rek\.?)[ \t]+\d[\d -]*[ \t]+(?:(?:a\.?n\.?|atas nama)[ \t]+)?(?=\S)/i, '')
    .replace(/[,;].*$/, '')
    .replace(/(?<=[A-Za-z0-9]{3})\.[ \t].*$/, '')
    .replace(/[ \t]+\d{1,2}[/-]\d{1,2}[/-]\d{2,4}.*$/, '')
    .replace(/[ \t]+\d{4}-\d{2}-\d{2}.*$/, '')
    .replace(/[ \t]+\d{1,2}:\d{2}.*$/, '')
    .replace(explicit ? /(?!)/ : STOP_WORDS, '').replace(/\s+/g, ' ').trim()
  // Leading account-number noise followed by a name.
  value = value.replace(/^[\d*xX][\d*xX -]{5,}(?=\s+\S)/, '').trim()
  value = value.replace(/^[\s:.\-]+|[\s:.\-,;]+$/g, '')
  if (!/[A-Za-z]{2}/.test(value)) return null
  if (/^(?:rp|idr)\b/i.test(value)) return null
  if (/^[\d*xX -]+$/.test(value) || GENERIC_ACCOUNT.test(value)) return null
  return value.slice(0, MAX_DESCRIPTION).trim() || null
}

const isLabelLine = (line: string) => /^[ \t]*[A-Za-z][A-Za-z ]{0,25}[ \t]*:/.test(line)

function findDescription(lines: string[]): string | null {
  for (const label of COLON_LABELS) {
    const pattern = new RegExp(`^[ \\t]*${label}[ \\t]*(?:[:\\-][ \\t]*(.*))?$`, 'i')
    for (let i = 0; i < lines.length; i++) {
      const m = pattern.exec(lines[i] ?? '')
      if (!m) continue
      let rest = m[1] ?? ''
      if (rest.trim() === '') {
        const next = lines.slice(i + 1).find((l) => l.trim() !== '')
        if (next === undefined || isLabelLine(next)) continue
        rest = next
      }
      const cleaned = cleanValue(rest, true)
      if (cleaned) return cleaned
    }
  }
  for (const line of lines) {
    const m = PHRASE_LABELS.exec(line)
    const cleaned = m ? cleanValue(m[1] ?? '') : null
    if (cleaned) return cleaned
  }
  for (const line of lines) {
    const m = MIDLINE.exec(line)
    const cleaned = m ? cleanValue(m[1] ?? '') : null
    if (cleaned) return cleaned
  }
  return null
}

export function parseBankNotification(text: string, today: DateOnly): ParsedBankNotification {
  const empty: ParsedBankNotification = { amount: null, date: null, description: null }
  try {
    if (typeof text !== 'string' || text.trim() === '') return empty
    parseDateOnly(today)
    const capped = text.slice(0, MAX_TEXT).replace(/[\u00a0\u1680\u2000-\u200b\u202f\u205f\u3000\ufeff]/g, ' ')
    const lines = splitLines(capped)
    return { amount: findAmount(lines), date: findDate(lines.join('\n'), today), description: findDescription(lines) }
  } catch {
    return empty
  }
}
