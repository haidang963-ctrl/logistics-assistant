// Internal Excel file of the booking list (any customer), as currently filtered on the Booking page.
// No prices, no profit, no internal notes. Times DD/MM/YYYY HH:mm in Vietnam time, written as text.
// exceljs is loaded on demand (only when someone exports), so it does not slow down the app.
import { supabase } from './supabase'
import { listBookings, route, type BookingFilter, type BookingListRow } from './bookings'
import { progressText, unitProgress } from './status'
import { STATUS_LABEL, TRANSPORT_LABEL } from './labels'
import type { BookingStatus, BookingUnitRow } from './database.types'
import { fmtDate, fmtDateTime, vnToday } from './time'

/** Safety cap so a huge list cannot freeze the browser. */
export const EXPORT_MAX = 5000

export const BOOKING_HEADER = ['Mã booking', 'Ngày booking', 'Loại vận chuyển', 'Khách hàng', 'Tuyến',
  'Ngày giờ vận chuyển', 'Xe / Cont', 'Nhà vận tải', 'Tiến độ xe', 'Trạng thái', 'Yêu cầu đặc biệt']
export const UNIT_HEADER = ['Mã booking', 'Xe số', 'Loại xe/cont', 'Số cont', 'Số seal', 'Tài xế', 'Điện thoại',
  'Biển số', 'Rơ moóc', 'Giờ lấy', 'Giờ giao', 'Trạng thái', 'Ghi chú']

type UnitLite = Pick<BookingUnitRow, 'booking_id' | 'seq' | 'vehicle_type' | 'container_no' | 'seal_no' | 'driver_name'
  | 'driver_phone' | 'truck_plate' | 'trailer_plate' | 'pickup_at' | 'delivery_at' | 'status' | 'notes'>

/** Pure: rows of both sheets (header first). */
export function buildBookingSheets(bookings: BookingListRow[], units: UnitLite[]) {
  const st = (s: string) => STATUS_LABEL[s as BookingStatus] ?? s
  const main = bookings.map((b) => [
    b.booking_code, fmtDate(b.booking_date), TRANSPORT_LABEL[b.transport_type] ?? b.transport_type,
    b.customer_name ?? '', route(b), fmtDateTime(b.transport_at),
    [b.unit_count, b.vehicle_type].filter(Boolean).join(' × '), b.supplier_name ?? '',
    progressText(unitProgress(b.booking_units ?? [])), st(b.status), b.special_instructions ?? '',
  ])
  const code = new Map(bookings.map((b) => [b.id, b.booking_code]))
  const order = new Map(bookings.map((b, i) => [b.id, i]))
  const unitRows = units
    .filter((u) => code.has(u.booking_id))
    .sort((a, z) => order.get(a.booking_id)! - order.get(z.booking_id)! || a.seq - z.seq)
    .map((u) => [code.get(u.booking_id)!, u.seq, u.vehicle_type ?? '', u.container_no ?? '', u.seal_no ?? '',
      u.driver_name ?? '', u.driver_phone ?? '', u.truck_plate ?? '', u.trailer_plate ?? '',
      fmtDateTime(u.pickup_at), fmtDateTime(u.delivery_at), st(u.status), u.notes ?? ''])
  return { main: [BOOKING_HEADER, ...main], units: [UNIT_HEADER, ...unitRows] }
}

export function bookingFileName(): string {
  return `BOOKING_NOI-BO_xuat-${fmtDate(vnToday()).replace(/\//g, '-')}.xlsx`
}

async function loadAll(orgId: string, f: BookingFilter): Promise<BookingListRow[]> {
  const all: BookingListRow[] = []
  for (let page = 0; all.length < EXPORT_MAX; page++) {
    const { rows, more } = await listBookings(orgId, f, page)
    all.push(...rows)
    if (!more) break
  }
  return all.slice(0, EXPORT_MAX)
}

async function loadUnits(ids: string[]): Promise<UnitLite[]> {
  const out: UnitLite[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('booking_units')
      .select('booking_id, seq, vehicle_type, container_no, seal_no, driver_name, driver_phone, truck_plate, trailer_plate, pickup_at, delivery_at, status, notes')
      .in('booking_id', ids.slice(i, i + 100))
    if (error) throw error
    out.push(...((data ?? []) as UnitLite[]))
  }
  return out
}

/** Builds the workbook in the browser and starts the download. Returns the row counts for the message. */
export async function exportBookingExcel(orgId: string, f: BookingFilter): Promise<{ bookings: number; units: number }> {
  const bookings = await loadAll(orgId, f)
  const units = await loadUnits(bookings.map((b) => b.id))
  const sheets = buildBookingSheets(bookings, units)
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  const add = (name: string, rows: (string | number)[][], widths: number[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })
    rows.forEach((r) => ws.addRow(r))
    ws.getRow(1).font = { bold: true }
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF4' } }
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w })
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: rows[0].length } }
  }
  add('Booking', sheets.main, [16, 13, 14, 26, 36, 17, 14, 22, 20, 15, 40])
  add('Xe - Container', sheets.units, [16, 7, 14, 15, 13, 20, 14, 13, 13, 17, 17, 15, 30])
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = bookingFileName()
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  return { bookings: bookings.length, units: units.length }
}
