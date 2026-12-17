import { FIELDS, normalise, type Booking, type BookingInput } from './fields'

// ExcelJS is large, so it is loaded only when the user exports or imports.
async function loadExcel() {
  const mod = await import('exceljs')
  return (mod as unknown as { default?: typeof mod }).default ?? mod
}

const SHEET = 'Bookings'

export async function exportBookings(rows: Booking[], fileLabel: string): Promise<void> {
  const buf = await buildWorkbook(rows, fileLabel)
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `bookings_${fileLabel.replace(/\W+/g, '-').toLowerCase()}_${stamp}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export async function buildWorkbook(rows: Booking[], fileLabel: string): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcel()
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  wb.created = new Date()

  const ws = wb.addWorksheet(SHEET, { views: [{ state: 'frozen', ySplit: 1 }] })
  ws.columns = FIELDS.map((f) => ({
    header: f.label,
    key: f.key,
    width: f.width ?? 15,
    style:
      f.type === 'date'
        ? { numFmt: 'dd/mm/yyyy' }
        : f.type === 'decimal'
          ? { numFmt: '#,##0.00' }
          : f.type === 'textarea'
            ? { alignment: { wrapText: true, vertical: 'top' } }
            : {},
  }))

  for (const r of rows) {
    const rec: Record<string, unknown> = {}
    for (const f of FIELDS) {
      const v = r[f.key]
      // Dates go in as real Excel dates (UTC midnight) so Excel can sort/filter them.
      rec[f.key] = f.type === 'date' && v ? new Date(`${String(v).slice(0, 10)}T00:00:00Z`) : v
    }
    ws.addRow(rec)
  }

  const header = ws.getRow(1)
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } }
  header.alignment = { vertical: 'middle' }
  header.height = 20
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: FIELDS.length } }

  const info = wb.addWorksheet('Export Info')
  info.columns = [{ width: 18 }, { width: 40 }]
  info.addRows([
    ['Exported at', new Date().toLocaleString()],
    ['Rows', rows.length],
    ['Scope', fileLabel],
    ['Restore', 'Use Import in the app. Rows are matched by Booking No.'],
  ])
  info.getColumn(1).font = { bold: true }

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer
}

export interface ParsedRow {
  rowNumber: number
  value: BookingInput
  errors: string[]
}

/** Reads an .xlsx file and returns every data row with its validation errors. */
export async function parseBookingsFile(file: Blob): Promise<ParsedRow[]> {
  const ExcelJS = await loadExcel()
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  const ws = wb.getWorksheet(SHEET) ?? wb.worksheets[0]
  if (!ws) throw new Error('The file has no worksheets.')

  // Map header cells to fields by label or by database key (case-insensitive).
  const lookup = new Map<string, (typeof FIELDS)[number]>()
  for (const f of FIELDS) {
    lookup.set(f.label.toLowerCase(), f)
    lookup.set(String(f.key).toLowerCase(), f)
  }
  const colToField = new Map<number, (typeof FIELDS)[number]>()
  ws.getRow(1).eachCell((cell, col) => {
    const f = lookup.get(cellText(cell.value).toLowerCase())
    if (f) colToField.set(col, f)
  })
  const found = new Set([...colToField.values()].map((f) => f.key))
  const missing = FIELDS.filter((f) => f.required && !found.has(f.key)).map((f) => f.label)
  if (missing.length) throw new Error(`Missing required column(s): ${missing.join(', ')}`)

  const out: ParsedRow[] = []
  const seen = new Map<string, number>()
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return
    const raw: Record<string, unknown> = {}
    let any = false
    colToField.forEach((f, col) => {
      const v = cellValue(row.getCell(col).value)
      if (v !== null && v !== '') any = true
      raw[f.key] = v
    })
    if (!any) return
    const { value, errors } = normalise(raw)
    const prev = value.booking_no ? seen.get(value.booking_no) : undefined
    if (prev) errors.push(`Booking No duplicated (also on row ${prev})`)
    else if (value.booking_no) seen.set(value.booking_no, rowNumber)
    out.push({ rowNumber, value, errors })
  })
  return out
}

type Cell = import('exceljs').CellValue

function cellValue(v: Cell): unknown {
  if (v === null || v === undefined) return null
  if (v instanceof Date || typeof v === 'number' || typeof v === 'boolean') return v
  if (typeof v === 'string') return v
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result as Cell) // formula
    if ('richText' in v || 'text' in v) return cellText(v)
    if ('error' in v) return null
  }
  return String(v)
}

function cellText(v: Cell): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'object' && !(v instanceof Date)) {
    if ('richText' in v) return v.richText.map((t) => t.text).join('').trim()
    if ('text' in v) return String(v.text).trim()
    if ('result' in v) return cellText(v.result as Cell)
  }
  return String(v).trim()
}
