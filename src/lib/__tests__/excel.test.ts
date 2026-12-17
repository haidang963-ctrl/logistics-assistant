import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { buildWorkbook, parseBookingsFile } from '../excel'
import { normalise, toIsoDate, type Booking } from '../fields'

const sample: Booking = {
  id: '00000000-0000-0000-0000-000000000001',
  booking_no: 'BK-2026-001',
  booking_date: '2026-12-01',
  status: 'In Transit',
  customer: 'Công ty ABC',
  shipper: 'Shipper Ltd',
  consignee: null,
  carrier: 'MSC',
  vessel_voyage: 'MSC ANNA / 123W',
  pol: 'VNSGN',
  pod: 'SGSIN',
  etd: '2026-12-05',
  eta: '2026-12-09',
  container_type: '40HC',
  container_qty: 2,
  container_no: 'MSCU1234567',
  commodity: 'Furniture',
  gross_weight_kg: 12500.5,
  volume_cbm: 65.25,
  notes: 'Line 1\nLine 2',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
}

describe('Excel round trip', () => {
  it('exports and re-imports the same values', async () => {
    const buf = await buildWorkbook([sample], 'all')
    const rows = await parseBookingsFile(new Blob([buf]))
    expect(rows).toHaveLength(1)
    expect(rows[0].errors).toEqual([])
    const { id: _id, created_at: _c, updated_at: _u, ...expected } = sample
    expect(rows[0].value).toEqual(expected)
  })

  it('reports bad rows and duplicates, accepts dd/mm/yyyy and key headers', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Sheet1')
    ws.addRow(['booking_no', 'Booking Date', 'Status', 'Customer', 'Container Qty'])
    ws.addRow(['A1', '25/12/2026', 'confirmed', 'X', 3])
    ws.addRow(['A1', '2026-12-26', 'Pending', 'Y', 1])
    ws.addRow(['A2', '31/02/2026', 'Lost', '', -1])
    ws.addRow([])
    const rows = await parseBookingsFile(new Blob([await wb.xlsx.writeBuffer()]))
    expect(rows).toHaveLength(3)
    expect(rows[0].errors).toEqual([])
    expect(rows[0].value.booking_date).toBe('2026-12-25')
    expect(rows[0].value.status).toBe('Confirmed')
    expect(rows[1].errors[0]).toMatch(/duplicated/)
    expect(rows[2].errors.join(' ')).toMatch(/invalid date/)
    expect(rows[2].errors.join(' ')).toMatch(/Status/)
    expect(rows[2].errors.join(' ')).toMatch(/Customer is required/)
    expect(rows[2].errors.join(' ')).toMatch(/invalid number/)
  })

  it('rejects a file without required columns', async () => {
    const wb = new ExcelJS.Workbook()
    wb.addWorksheet('Bookings').addRow(['Foo', 'Bar'])
    await expect(parseBookingsFile(new Blob([await wb.xlsx.writeBuffer()]))).rejects.toThrow(/Missing required/)
  })
})

describe('normalise', () => {
  it('handles Excel serial dates and comma numbers', () => {
    expect(toIsoDate(46022)).toBe('2025-12-31')
    const { value, errors } = normalise({ booking_no: ' X ', booking_date: '2026-01-02', status: 'Pending', customer: 'C', gross_weight_kg: '1,234.5' })
    expect(errors).toEqual([])
    expect(value.booking_no).toBe('X')
    expect(value.gross_weight_kg).toBe(1234.5)
  })
})
