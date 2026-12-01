import type { MutationsData, ReportData } from './export-data'
import { pdfIdr } from './export-data'

const BRAND: [number, number, number] = [25, 62, 50]
const MARGIN = 14

async function startDocument(title: string, subtitle: string) {
  // Loaded on demand so the PDF libraries stay out of the main bundle.
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(...BRAND).text('kinsen.', MARGIN, 18)
  doc.setFontSize(14).setTextColor(30, 30, 30).text(title, MARGIN, 28)
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(110, 110, 110)
  doc.text(subtitle, MARGIN, 34)
  doc.text(`Generated ${new Date().toLocaleString('en-GB')}`, MARGIN, 39)
  return { doc, autoTable, startY: 45 }
}

function addPageNumbers(doc: import('jspdf').jsPDF) {
  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page).setFontSize(8).setTextColor(130, 130, 130)
    doc.text(`Page ${page} of ${pages}`, doc.internal.pageSize.getWidth() - MARGIN, doc.internal.pageSize.getHeight() - 8, { align: 'right' })
  }
}

export async function createMutationsPdf(data: MutationsData): Promise<Blob> {
  const { doc, autoTable, startY } = await startDocument('Transaction mutations', `${data.window.label} · ${data.count} ${data.count === 1 ? 'transaction' : 'transactions'}`)
  autoTable(doc, {
    startY,
    head: [data.head],
    body: data.rows.length ? data.rows : [[{ content: 'No transactions in this range.', colSpan: data.head.length, styles: { halign: 'center' } }]],
    foot: data.rows.length ? [[{ content: 'Total spent', colSpan: data.head.length - 1 }, `-${pdfIdr(data.total)}`]] : undefined,
    headStyles: { fillColor: BRAND },
    footStyles: { fillColor: [235, 235, 228], textColor: 30, fontStyle: 'bold' },
    styles: { fontSize: 9 },
    columnStyles: { 4: { halign: 'right' } },
    showFoot: 'lastPage',
  })
  addPageNumbers(doc)
  return doc.output('blob')
}

export async function createReportPdf(data: ReportData): Promise<Blob> {
  const { doc, autoTable, startY } = await startDocument('Budget report', data.window.label)
  const section = (title: string, head: string[], rows: string[][], rightFrom: number) => {
    const last = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
    const y = last ? last.finalY + 10 : startY
    doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(30, 30, 30).text(title, MARGIN, y)
    autoTable(doc, {
      startY: y + 3,
      head: [head],
      body: rows.length ? rows : [[{ content: 'Nothing to show.', colSpan: head.length, styles: { halign: 'center' } }]],
      headStyles: { fillColor: BRAND },
      styles: { fontSize: 9 },
      columnStyles: Object.fromEntries(head.map((_, index) => [index, { halign: index >= rightFrom ? 'right' as const : 'left' as const }])),
    })
  }
  section('Summary', ['Measure', 'Value'], data.summary, 1)
  section('Categories', data.categoryHead, data.categoryRows, 1)
  section('Upcoming commitments', data.commitmentHead, data.commitmentRows, 3)
  section('Largest expenses', data.topHead, data.topRows, 3)
  addPageNumbers(doc)
  return doc.output('blob')
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
