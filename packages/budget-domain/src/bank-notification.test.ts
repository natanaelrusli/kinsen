import { describe, expect, it } from 'vitest'
import { parseBankNotification } from './bank-notification.js'
import type { DateOnly } from './model.js'

const today = '2026-12-03' as DateOnly
const parse = (text: string) => parseBankNotification(text, today)

describe('amount', () => {
  it.each([
    ['Rp 25.000', 25000],
    ['Rp25.000,00', 25000],
    ['IDR 25,000.00', 25000],
    ['IDR 1.250.000,00', 1250000],
    ['Rp. 50.000', 50000],
    ['Rp 1,250,000', 1250000],
    ['Rp 15000', 15000],
    ['Rp 25.000,50', 25001],
    ['IDR 12,500.49', 12500],
  ])('parses %s', (text, expected) => {
    expect(parse(`Pembayaran berhasil ${text}`).amount).toBe(expected)
  })

  it('never takes the balance', () => {
    expect(parse('Saldo Rp 5.000.000\nNominal Rp 35.000').amount).toBe(35000)
    expect(parse('Transaksi Rp 35.000\nSisa saldo: Rp 4.965.000,00').amount).toBe(35000)
    expect(parse('Balance: IDR 9,000,000.00').amount).toBeNull()
    expect(parse('Sisa Saldo Rp 100.000').amount).toBeNull()
  })

  it('prefers nominal over fee', () => {
    expect(parse('Biaya admin Rp 2.500\nNominal Transfer Rp 100.000').amount).toBe(100000)
    expect(parse('Biaya Rp 6.500').amount).toBeNull()
  })

  it('uses a label on the previous line', () => {
    expect(parse('Saldo\nRp 9.000.000\nJumlah\nRp 20.000').amount).toBe(20000)
  })

  it('falls back to the first unlabelled non-balance amount', () => {
    expect(parse('Anda membayar Rp 12.000 dan Rp 3.000').amount).toBe(12000)
  })

  it('rejects zero and malformed numbers', () => {
    expect(parse('Rp 0').amount).toBeNull()
    expect(parse('Rp 1.2345.678').amount).toBeNull()
    expect(parse('Rp 99999999999999999999999').amount).toBeNull()
  })
})

describe('amount label windows and limits', () => {
  it('classifies each amount by its own label on single-line text', () => {
    expect(parse('Saldo Rp 2.000.000 Transfer Rp 150.000').amount).toBe(150000)
    expect(parse('Sisa saldo Rp 2.000.000, belanja Rp 150.000').amount).toBe(150000)
    expect(parse('Rp 20.000 (biaya Rp 2.500) total Rp 22.500').amount).toBe(22500)
  })

  it('rejects amounts above 1e12', () => {
    expect(parse('Rp 1.000.000.000.001').amount).toBeNull()
    expect(parse('Rp 1.000.000.000.000').amount).toBe(1_000_000_000_000)
  })
})

describe('mid-line descriptions', () => {
  it('extracts merchant after an amount or date', () => {
    expect(parse('Pembayaran QRIS Rp25.000 ke WARUNG MAKAN SEDERHANA pada 02/12/2026').description).toBe('WARUNG MAKAN SEDERHANA')
    expect(parse('Transaksi Rp 45.000 tgl 02/12/2026 di INDOMARET').description).toBe('INDOMARET')
  })

  it('does not capture amounts or dates as merchant', () => {
    expect(parse('Transaksi Rp 45.000 di Rp 5.000').description).toBeNull()
    expect(parse('Dikirim 02/12/2026 ke 12/12/2026').description).toBeNull()
  })
})

describe('date', () => {
  it.each([
    ['Tanggal 25/11/2026 14:32:10 WIB', '2026-11-25'],
    ['Tgl: 05-11-2026', '2026-11-05'],
    ['25 Nov 2026 10:00 WIB', '2026-11-25'],
    ['3 Des 2026', '2026-12-03'],
    ['17 Agustus 2026', '2026-08-17'],
    ['01 Agu 2026', '2026-08-01'],
    ['01 Agt 2026', '2026-08-01'],
    ['01 Aug 2026', '2026-08-01'],
    ['10 Mei 2026', '2026-05-10'],
    ['10 Okt 2026', '2026-10-10'],
    ['10 Oct 2026', '2026-10-10'],
    ['10 Dec 2025', '2025-12-10'],
    ['02-Jan-2026', '2026-01-02'],
    ['25/11/26', '2026-11-25'],
    ['25 Nov 26', '2026-11-25'],
    ['2026-11-25', '2026-11-25'],
  ])('parses %s', (text, expected) => {
    expect(parse(`Transaksi ${text}`).date).toBe(expected)
  })

  it('allows today and rejects future dates', () => {
    expect(parse('03/12/2026').date).toBe('2026-12-03')
    expect(parse('04/12/2026').date).toBeNull()
    expect(parse('1 Jan 2027').date).toBeNull()
  })

  it('rejects invalid calendar dates and unknown months', () => {
    expect(parse('31/02/2026').date).toBeNull()
    expect(parse('32 Nov 2026').date).toBeNull()
    expect(parse('10 Foo 2026').date).toBeNull()
    expect(parse('29 Feb 2025').date).toBeNull()
    expect(parse('29 Feb 2024').date).toBe('2024-02-29')
  })

  it('does not mistake an amount for a year', () => {
    expect(parse('12 Mei 25.000').date).toBeNull()
  })

  it('returns null when absent', () => {
    expect(parse('Rp 10.000').date).toBeNull()
  })
})

describe('description', () => {
  it.each([
    ['Merchant: INDOMARET SUDIRMAN', 'INDOMARET SUDIRMAN'],
    ['Merchant\nKOPI KENANGAN', 'KOPI KENANGAN'],
    ['Tujuan : GOPAY - BUDI', 'GOPAY - BUDI'],
    ['Kepada: Warung Bu Ani', 'Warung Bu Ani'],
    ['Penerima : SITI RAHAYU', 'SITI RAHAYU'],
    ['Ke: 1234567890 BUDI SANTOSO', 'BUDI SANTOSO'],
    ['Berita: bayar makan siang', 'bayar makan siang'],
    ['Keterangan: Pulsa Telkomsel', 'Pulsa Telkomsel'],
    ['Toko: Alfamart Cabang 12', 'Alfamart Cabang 12'],
    ['Lokasi: Grand Indonesia', 'Grand Indonesia'],
    ['Pembayaran ke Tokopedia pada 25/11/2026', 'Tokopedia'],
    ['Transaksi di STARBUCKS PIK Rp 55.000', 'STARBUCKS PIK'],
    ['QRIS Payment to WARUNG SATE PAK DE', 'WARUNG SATE PAK DE'],
  ])('extracts from %s', (text, expected) => {
    expect(parse(`Info\n${text}\nRp 10.000`).description).toBe(expected)
  })

  it('follows label priority', () => {
    expect(parse('Berita: titip\nMerchant: GRAB').description).toBe('GRAB')
  })

  it('skips account-number-only values', () => {
    expect(parse('Tujuan: 1234567890\nBerita: uang kos').description).toBe('uang kos')
    expect(parse('Ke: 1234567890').description).toBeNull()
  })

  it('collapses whitespace and truncates to 100 chars', () => {
    expect(parse('Merchant:   TOKO    BAGUS   ').description).toBe('TOKO BAGUS')
    const long = parse(`Merchant: ${'A'.repeat(300)}`).description
    expect(long).toHaveLength(100)
  })

  it('is null when nothing sensible', () => {
    expect(parse('Rp 10.000 berhasil').description).toBeNull()
    expect(parse('Merchant:\nTanggal: 25/11/2026').description).toBeNull()
  })
})

describe('full notifications', () => {
  it('parses a BCA email', () => {
    const text = `Transaksi Berhasil\nTanggal: 25 Nov 2026 14:32:10 WIB\nMerchant: INDOMARET FRESH\nNominal: IDR 87.500,00\nBiaya Admin: IDR 0,00\nSaldo: IDR 3.412.000,00`
    expect(parse(text)).toEqual({ amount: 87500, date: '2026-11-25', description: 'INDOMARET FRESH' })
  })

  it('parses an m-BCA transfer', () => {
    const text = `m-Transfer Berhasil\n02/12/2026 09:15:44\nKe 8830123456 BUDI SANTOSO\nRp 500.000,00\nBiaya Rp 2.500`
    const result = parse(text)
    expect(result.amount).toBe(500000)
    expect(result.date).toBe('2026-12-02')
  })

  it('parses a QRIS notification', () => {
    const text = 'Pembayaran QRIS ke WARUNG KOPI JOSS sebesar Rp25.000 pada 01-12-2026 08:01 WIB. Sisa saldo Rp1.975.000'
    expect(parse(text)).toEqual({ amount: 25000, date: '2026-12-01', description: 'WARUNG KOPI JOSS' })
  })
})

describe('robustness', () => {
  it('returns all-null for empty and garbage input', () => {
    const empty = { amount: null, date: null, description: null }
    expect(parse('')).toEqual(empty)
    expect(parse('   \n\t')).toEqual(empty)
    expect(parse('lorem ipsum dolor sit amet')).toEqual(empty)
    expect(parse('Rp Rp Rp ,,,... ::: //-- Merchant:')).toEqual(empty)
    expect(parse('\u0000￿💥')).toEqual(empty)
    expect(parseBankNotification(undefined as unknown as string, today)).toEqual(empty)
    expect(parseBankNotification('Rp 10.000', 'bad' as DateOnly)).toEqual(empty)
  })

  it('handles very long input quickly', () => {
    const started = Date.now()
    const inputs = [
      'Rp ' + '1.'.repeat(50000),
      '1/'.repeat(50000),
      'Merchant:' + ' '.repeat(100000) + 'x',
      '9'.repeat(100000),
      ' '.repeat(100000) + 'Rp 5.000',
    ]
    for (const input of inputs) parse(input)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('ignores content past the 5000 char cap', () => {
    expect(parse(`${' '.repeat(5000)}Rp 10.000`).amount).toBeNull()
  })
})

describe('review round 3', () => {
  it('normalises unicode spaces', () => {
    const a = parse('Transfer Rp\u00a050.000 ke Budi')
    expect(a.amount).toBe(50000)
    expect(a.description).toBe('Budi')
    expect(parse('Nominal:\u00a0Rp\u00a050.000').amount).toBe(50000)
    expect(parse('Nominal:\u202fRp\u200950.000\u3000').amount).toBe(50000)
  })

  it('uses a previous-line label only when that line has no amount', () => {
    expect(parse('Saldo Rp 5.000.000\nRp 100.000 Transfer ke Budi').amount).toBe(100000)
    expect(parse('Transaksi Debit\nSaldo Rp 1.000.000\nRp 50.000').amount).toBe(50000)
    expect(parse('Biaya Rp 2.500\nRp 100.000').amount).toBe(100000)
  })

  it('handles trailing and nearest labels', () => {
    expect(parse('Rp 2.500 biaya admin dan transfer Rp 100.000').amount).toBe(100000)
    expect(parse('Rp 2.500 biaya admin').amount).toBeNull()
    expect(parse('Transfer Rp 100.000 ke Budi, biaya admin Rp 2.500').amount).toBe(100000)
    expect(parse('Nominal: Rp 50.000\nSaldo: Rp 900.000').amount).toBe(50000)
    expect(parse('Saldo Rp 2.000.000 Transfer Rp 150.000').amount).toBe(150000)
    expect(parse('Rp 1.000.000.000.001').amount).toBeNull()
  })

  it.each([
    ['Transfer Rp 1.250.000 ke BUDI. Biaya Rp 6.500. Saldo Rp 3.000.000', 'BUDI'],
    ['Rp 100.000 ke Budi Biaya Rp 2.500', 'Budi'],
    ['Transfer Rp 100.000 ke Budi, biaya admin Rp 2.500', 'Budi'],
    ['Rp100.000 ke Ani 03/12/2026', 'Ani'],
    ['Rp25.000 ke WARUNG MAKAN 3/12/2026 19:30', 'WARUNG MAKAN'],
    ['Transfer Rp 50.000 ke rekening 8830123456 a.n. SITI', 'SITI'],
    ['You paid Rp 75.000 to GOJEK on 30/11/2026', 'GOJEK'],
    ['Rp 20.000 ke PT. MAJU JAYA', 'PT. MAJU JAYA'],
  ])('cleans merchant in %s', (text, expected) => {
    expect(parse(text).description).toBe(expected)
  })
})

describe('review round 4', () => {
  it.each([
    ['Limit kartu Rp 10.000.000\nRp 33.000 di Burger King', 33000],
    ['Limit Rp 5.000.000\nRp 25.000 di Toko', 25000],
    ['Plafon Rp 5.000.000 Rp 25.000', 25000],
    ['Credit limit IDR 5,000,000. Spent IDR 25,000', 25000],
    ['Rp 5.000.000 limit\nRp 25.000', 25000],
    ['Rp 5.000.000 tersedia\nRp 25.000', 25000],
    ['IDR 5,000,000 available\nIDR 25,000 purchase', 25000],
    ['Cashback Rp 5.000\nPembelian Rp 25.000', 25000],
    ['Diskon Rp 5.000\nRp 20.000', 20000],
    ['Poin Rp 5.000 Rp 25.000 di Toko', 25000],
    ['Voucher Rp 50.000\nPembelian Rp 25.000', 25000],
    ['Minimum payment Rp 150.000\nTotal tagihan Rp 3.000.000', 3000000],
    ['Rp 50.000 Saldo Rp 1.000.000', 50000],
    ['Pembelian Rp 50.000 Saldo Rp 1.000.000', 50000],
    ['Rp 1.000.000 Saldo Rp 2.000.000 Biaya Rp 2.500', 1000000],
    ['Rp 1.000.000 (biaya Rp 2.500)', 1000000],
    ['Rp 2.500 biaya admin dan transfer Rp 100.000', 100000],
    ['Rp 100.000 biaya admin Rp 2.500', 100000],
    ['Merchant: PT. Sinar Admin Jaya\nRp 10.000', 10000],
    ['Merchant: Saldo Mart\nRp 10.000', 10000],
    ['Rp 25.00', 25],
    ['Rp 1.250.000,00', 1250000],
    ['Anda membayar Rp 12.000 dan Rp 3.000', 12000],
  ])('amount of %s', (text, expected) => {
    expect(parse(text).amount).toBe(expected)
  })

  it.each([
    'IDR 1.5 juta', 'IDR 2.5 jt', 'Rp 12.5', 'Rp 5 ribu', 'Rp 50k',
    'Rp 2.500 biaya admin',
    'Saldo Rp 1.000.000 Rp 12.000 dan Rp 3.000',
  ])('null amount for %s', (text) => {
    expect(parse(text).amount).toBeNull()
  })

  it.each([
    ['Merchant: Kopi at Home', 'Kopi at Home'],
    ['Merchant: Kedai Fee', 'Kedai Fee'],
    ['Merchant: PT. Sinar Admin Jaya', 'PT. Sinar Admin Jaya'],
    ['Rp 10.000 di PT Sisa Rasa', 'PT Sisa Rasa'],
    ['Rp 100.000 ke Budi Biaya Rp 2.500', 'Budi'],
    ['Transfer Rp 100.000 ke Budi, biaya admin Rp 2.500', 'Budi'],
    ['Rp 100.000 ke Budi biaya admin Rp 2.500', 'Budi'],
  ])('description of %s', (text, expected) => {
    expect(parse(text).description).toBe(expected)
  })

  it('rejects generic account descriptions', () => {
    expect(parse('You sent Rp 10.000 to account 1234567890').description).toBeNull()
    expect(parse('You sent Rp 10.000 to your account').description).toBeNull()
  })
})

describe('review round 5', () => {
  it.each([
    ['Biaya Transfer: Rp 6.500\nNominal: Rp 1.000.000', 1000000],
    ['Biaya Transfer Rp 6.500 Nominal Rp 1.000.000', 1000000],
    ['Biaya transaksi Rp 2.500\nNominal Rp 100.000', 100000],
    ['Fee transaksi Rp 2.500 Nominal Rp 100.000', 100000],
    ['Biaya pembayaran Rp 2.500 Total Rp 100.000', 100000],
    ['Biaya tarik tunai Rp 6.500 Jumlah Rp 500.000', 500000],
    ['Admin fee transfer Rp 2.500 Nominal Rp 100.000', 100000],
    ['Transfer fee Rp 6.500. Amount Rp 1.000.000', 1000000],
    ['Pembayaran minimal Rp 350.000. Total tagihan Rp 3.500.000', 3500000],
    ['Pembayaran minimal Rp 350.000\nTotal tagihan Rp 3.500.000', 3500000],
    ['Min. payment Rp 350.000. Statement balance Rp 3.500.000', 3500000],
    ['Subtotal Rp 100.000 PPN Rp 10.000 Total Rp 110.000', 110000],
    ['Your card was charged IDR 1,250,000.00 at AMAZON on 01 Dec 2026. Available limit IDR 20,000,000', 1250000],
    ['Pembelian di Toko Saldo Jaya Rp 25.000', 25000],
    ['Pembelian di Point Coffee Rp 25.000', 25000],
    ['Pembayaran di Warung Admin Rp 25.000', 25000],
    ['Pembelian di Sisa Rasa Rp 25.000', 25000],
    ['Top up GoPay berhasil Rp100.000 Saldo GoPay Rp 250.000', 100000],
    ['Rp 50.000 Saldo Mandiri Rp 1.000.000', 50000],
  ])('amount of %s', (text, expected) => {
    expect(parse(text).amount).toBe(expected)
  })

  it.each([
    'Biaya Transfer Rp 6.500',
    'Tagihan minimal Rp 350.000',
    'Pembayaran QRIS ke X berhasil.\nSisa saldo rekening Anda setelah transaksi ini adalah Rp 5.000.000',
    'Your remaining balance after this transaction is Rp 5.000.000',
    'Sisa saldo Anda setelah transaksi\nRp 5.000.000',
    'Batas transaksi harian Rp 25.000.000',
  ])('null amount for %s', (text) => {
    expect(parse(text).amount).toBeNull()
  })

  it('stops merchant at cashback and completion words', () => {
    expect(parse('Pembelian Rp 75.000 di STARBUCKS Cashback Rp 5.000').description).toBe('STARBUCKS')
    expect(parse('Payment of Rp 50.000 to Netflix successful.').description).toBe('Netflix')
  })
})
