// Internal Excel file of the booking list (any customer, Brotex included), as currently filtered on the Booking page.
// Gói 1 (docs/GOI-1-VA-GOI-2.md): ONE sheet "Tổng hợp", one row per vehicle trip.
//  * Normal booking: one row per vehicle; a booking without vehicles still gets one row.
//  * Brotex container: exactly 2 rows (Đóng hàng, Giao hàng) from the current (active) trip of each purpose,
//    i.e. the last driver; replaced / cancelled trips are not written.
// No prices, no profit, no internal notes. Times DD/MM/YYYY HH:mm in Vietnam time, written as text.
// "Chưa giao / Đã giao / Huỷ chuyến" only exists in this file: statuses in the app do not change.
// exceljs is loaded on demand (only when someone exports), so it does not slow down the app.
import { supabase } from './supabase'
import { listBookings, route, type BookingFilter, type BookingListRow } from './bookings'
import { loadBrotexForBookings, type BrotexContainer, type UnitTrip } from './brotex'
import { TRANSPORT_LABEL } from './labels'
import type { BookingStatus, BookingUnitRow, TransportType, TripPurpose } from './database.types'
import { fmtDate, fmtDateTime, vnToday } from './time'

/** Safety cap so a huge list cannot freeze the browser. */
export const EXPORT_MAX = 5000

export const SUMMARY_HEADER = ['Mã booking', 'Ngày booking', 'Loại V/C', 'Khách hàng', 'Tuyến', 'SL x Loại',
  'Nhà vận tải', 'Tài xế', 'Điện thoại', 'Biển số xe', 'Số cont', 'Khu vực đóng hàng', 'Mục đích', 'Bắt đầu',
  'Hoàn thành', 'Trạng thái', 'Số ngày neo', 'Kiểm hoá', 'Remark']
export const SUMMARY_WIDTHS = [16, 13, 11, 28, 36, 12, 22, 20, 13, 13, 14, 20, 16, 17, 17, 12, 12, 9, 40]

export const PURPOSE_TEXT: Record<TransportType, string> = {
  Export: 'Giao hàng xuất',
  Import: 'Giao hàng nhập',
  Domestic: 'Giao hàng',
}
const BRX_PURPOSE: Record<TripPurpose, string> = { pack: 'Đóng hàng', deliver: 'Giao hàng' }

export type ExcelStatus = 'Chưa giao' | 'Đã giao' | 'Huỷ chuyến'
const DONE: BookingStatus[] = ['Delivered', 'Completed']

export type UnitLite = Pick<BookingUnitRow, 'id' | 'booking_id' | 'seq' | 'vehicle_type' | 'container_no' | 'driver_name'
  | 'driver_phone' | 'truck_plate' | 'pickup_at' | 'delivery_at' | 'status' | 'notes'>
  & { packing_area?: string | null; inspection?: boolean | null }
export type ContLite = Pick<BrotexContainer, 'unit_id' | 'anchor_days' | 'anchor_provisional' | 'packed_at' | 'delivered_at'>
export type TripLite = Pick<UnitTrip, 'unit_id' | 'trip_no' | 'purpose' | 'state' | 'trip_at' | 'supplier_name'
  | 'driver_name' | 'driver_phone' | 'truck_plate'>

type Cell = string | number

/** Pure: all rows of the sheet (header first), in list order, vehicles by number. */
export function buildSummaryRows(bookings: BookingListRow[], units: UnitLite[], containers: ContLite[], trips: TripLite[]): Cell[][] {
  const unitsOf = new Map<string, UnitLite[]>()
  for (const u of units) unitsOf.set(u.booking_id, [...(unitsOf.get(u.booking_id) ?? []), u])
  const cont = new Map(containers.map((c) => [c.unit_id, c]))
  // Current trip per container and purpose: the active one with the highest number (the last driver)
  const current = new Map<string, TripLite>()
  for (const t of trips) {
    if (t.state !== 'active') continue
    const k = `${t.unit_id}|${t.purpose}`
    const cur = current.get(k)
    if (!cur || t.trip_no > cur.trip_no) current.set(k, t)
  }

  const out: Cell[][] = [SUMMARY_HEADER]
  for (const b of bookings) {
    const head = [b.booking_code, fmtDate(b.booking_date), TRANSPORT_LABEL[b.transport_type] ?? b.transport_type,
      b.customer_name ?? '', route(b)]
    const bookingCancelled = b.status === 'Cancelled'
    const list = [...(unitsOf.get(b.id) ?? [])].sort((a, z) => a.seq - z.seq)
    if (!list.length) {
      out.push([...head, [b.unit_count, b.vehicle_type].filter((x) => x !== null && x !== '').join(' × '),
        b.supplier_name ?? '', '', '', '', '', b.packing_area ?? '', PURPOSE_TEXT[b.transport_type] ?? '', fmtDateTime(b.transport_at), '',
        bookingCancelled ? 'Huỷ chuyến' : DONE.includes(b.status) ? 'Đã giao' : 'Chưa giao', '', '',
        b.special_instructions ?? ''])
      continue
    }
    for (const u of list) {
      const qty = u.vehicle_type || b.vehicle_type ? `1 × ${u.vehicle_type || b.vehicle_type}` : '1'
      const remark = [b.special_instructions, u.notes].map((x) => (x ?? '').trim()).filter(Boolean).join(' | ')
      const insp = u.inspection ? '✓' : ''
      const cancelled = bookingCancelled || u.status === 'Cancelled'
      const c = cont.get(u.id)
      if (!c) {
        out.push([...head, qty, b.supplier_name ?? '', u.driver_name ?? '', u.driver_phone ?? '', u.truck_plate ?? '',
          u.container_no ?? '', u.packing_area || b.packing_area || '', PURPOSE_TEXT[b.transport_type] ?? '', fmtDateTime(u.pickup_at),
          fmtDateTime(u.delivery_at), cancelled ? 'Huỷ chuyến' : DONE.includes(u.status) ? 'Đã giao' : 'Chưa giao',
          '', insp, remark])
        continue
      }
      const delivered = !!c.delivered_at || DONE.includes(u.status)
      for (const purpose of ['pack', 'deliver'] as const) {
        const t = current.get(`${u.id}|${purpose}`)
        const end = purpose === 'pack' ? c.packed_at : c.delivered_at
        const done = purpose === 'pack' ? !!c.packed_at || delivered : delivered
        const anchor = purpose === 'deliver' && c.anchor_days != null
          ? (c.anchor_provisional ? `${c.anchor_days} (tạm tính)` : c.anchor_days) : ''
        out.push([...head, qty, t?.supplier_name ?? b.supplier_name ?? '', t?.driver_name ?? '', t?.driver_phone ?? '',
          t?.truck_plate ?? '', u.container_no ?? '', u.packing_area || b.packing_area || '', BRX_PURPOSE[purpose], fmtDateTime(t?.trip_at),
          fmtDateTime(end), cancelled ? 'Huỷ chuyến' : done ? 'Đã giao' : 'Chưa giao', anchor, insp, remark])
      }
    }
  }
  return out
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
    // '*' so the file still works before migration 0006 (packing_area / inspection then simply stay empty)
    const { data, error } = await supabase.from('booking_units').select('*').in('booking_id', ids.slice(i, i + 100))
    if (error) throw error
    out.push(...((data ?? []) as UnitLite[]))
  }
  return out
}

/** Builds the workbook in the browser and starts the download. Returns the counts for the message. */
export async function exportBookingExcel(orgId: string, f: BookingFilter): Promise<{ bookings: number; rows: number }> {
  const bookings = await loadAll(orgId, f)
  const ids = bookings.map((b) => b.id)
  const [units, brx] = await Promise.all([loadUnits(ids), loadBrotexForBookings(ids)])
  const rows = buildSummaryRows(bookings, units, brx.containers, brx.trips)
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  const ws = wb.addWorksheet('Tổng hợp', { views: [{ state: 'frozen', ySplit: 1 }] })
  rows.forEach((r) => ws.addRow(r))
  ws.getRow(1).font = { bold: true }
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF4' } }
  SUMMARY_WIDTHS.forEach((w, i) => { ws.getColumn(i + 1).width = w })
  ws.getColumn(18).alignment = { horizontal: 'center' }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: SUMMARY_HEADER.length } }
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = bookingFileName()
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  return { bookings: bookings.length, rows: rows.length - 1 }
}

// ---------------------------------------------------------------------------------------------------------------
// "Xuất Excel Brotex" (Dang 19/12): list sent to the person who registers gate papers at Brotex.
// One table per carrier (NVT): title "BROTEX / <NVT>", columns STT | NGÀY LẤY HÀNG | TÊN TÀI XẾ | SĐT | SỐ XE | SỐ CONT.
// Two lists (Dang 19/12): lấy hàng = Đóng hàng trips (giấy vào cổng), giao hàng = Giao hàng trips (giấy ra cổng).
// Source: the current (active) trip of that purpose of every Brotex container in the filtered list; cancelled
// bookings / containers are left out. Date = trip date in Vietnam time, DD/MM/YY like Dang's sample.
export const GATE_HEADER = ['STT', 'NGÀY LẤY HÀNG', 'TÊN TÀI XẾ', 'SĐT', 'SỐ XE', 'SỐ CONT']
/** Header for a purpose: lấy hàng (Đóng hàng trip, giấy vào cổng) or giao hàng (Giao hàng trip, giấy ra cổng) */
export function gateHeader(purpose: TripPurpose): string[] {
  return purpose === 'pack' ? GATE_HEADER : GATE_HEADER.map((h, i) => (i === 1 ? 'NGÀY GIAO HÀNG' : h))
}
export const GATE_WIDTHS = [6, 16, 26, 14, 14, 16]
export const NO_SUPPLIER = 'CHƯA CÓ NHÀ VẬN TẢI'

export interface GateTable { supplier: string; rows: Cell[][] }

/** "21/12/26" (Vietnam date, 2-digit year) */
export function fmtShortDate(iso: string | null | undefined): string {
  const d = fmtDate(iso)
  return d ? `${d.slice(0, 6)}${d.slice(8)}` : ''
}

/** Pure: tables by carrier (A→Z), rows by pickup date then container number. */
export function buildBrotexGateTables(bookings: BookingListRow[], units: UnitLite[], containers: ContLite[], trips: TripLite[],
  purpose: TripPurpose = 'pack'): GateTable[] {
  const bookingOf = new Map(bookings.map((b) => [b.id, b]))
  const unitOf = new Map(units.map((u) => [u.id, u]))
  const isBrotex = new Set(containers.map((c) => c.unit_id))
  const current = new Map<string, TripLite>()
  for (const t of trips) {
    if (t.state !== 'active' || t.purpose !== purpose || !isBrotex.has(t.unit_id)) continue
    const cur = current.get(t.unit_id)
    if (!cur || t.trip_no > cur.trip_no) current.set(t.unit_id, t)
  }
  type Item = { supplier: string; at: string; t: TripLite; u: UnitLite }
  const items: Item[] = []
  for (const [unitId, t] of current) {
    const u = unitOf.get(unitId)
    const b = u && bookingOf.get(u.booking_id)
    if (!u || !b || b.status === 'Cancelled' || u.status === 'Cancelled') continue
    const supplier = (t.supplier_name || b.supplier_name || '').trim() || NO_SUPPLIER
    items.push({ supplier, at: t.trip_at ?? '', t, u })
  }
  const groups = new Map<string, Item[]>()
  for (const i of items) groups.set(i.supplier, [...(groups.get(i.supplier) ?? []), i])
  return [...groups.keys()].sort((a, z) => a.localeCompare(z, 'vi')).map((supplier) => ({
    supplier,
    rows: groups.get(supplier)!
      .sort((a, z) => a.at.localeCompare(z.at) || (a.u.container_no ?? '').localeCompare(z.u.container_no ?? ''))
      .map((i, n) => [n + 1, fmtShortDate(i.t.trip_at), i.t.driver_name ?? '', i.t.driver_phone ?? '', i.t.truck_plate ?? '',
        i.u.container_no ?? '']),
  }))
}

export function brotexGateFileName(purpose: TripPurpose = 'pack'): string {
  return `BROTEX_${purpose === 'pack' ? 'LAY-HANG' : 'GIAO-HANG'}_xuat-${fmtDate(vnToday()).replace(/\//g, '-')}.xlsx`
}

/** Builds the gate list workbook and starts the download. Returns the counts for the message. */
export async function exportBrotexGateExcel(orgId: string, f: BookingFilter, purpose: TripPurpose = 'pack'): Promise<{ tables: number; rows: number }> {
  const bookings = await loadAll(orgId, f)
  const ids = bookings.map((b) => b.id)
  const [units, brx] = await Promise.all([loadUnits(ids), loadBrotexForBookings(ids)])
  const tables = buildBrotexGateTables(bookings, units, brx.containers, brx.trips, purpose)
  const header = gateHeader(purpose)
  const count = tables.reduce((s, t) => s + t.rows.length, 0)
  if (!count) return { tables: 0, rows: 0 }
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  const ws = wb.addWorksheet(purpose === 'pack' ? 'Lấy hàng' : 'Giao hàng', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  GATE_WIDTHS.forEach((w, i) => { ws.getColumn(i + 1).width = w })
  const thin = { style: 'thin' as const }
  const border = { top: thin, left: thin, bottom: thin, right: thin }
  const font = { name: 'Times New Roman', size: 12 }
  let r = 1
  for (const t of tables) {
    ws.mergeCells(r, 1, r, GATE_HEADER.length)
    const title = ws.getCell(r, 1)
    title.value = `BROTEX / ${t.supplier.toUpperCase()}`
    title.font = { ...font, bold: true, size: 13 }
    title.alignment = { horizontal: 'center', vertical: 'middle' }
    for (let c = 1; c <= GATE_HEADER.length; c++) ws.getCell(r, c).border = border
    ws.getRow(r).height = 22
    r++
    const head = ws.getRow(r)
    header.forEach((h, i) => {
      const cell = head.getCell(i + 1)
      cell.value = h
      cell.font = { ...font, bold: true }
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
      cell.border = border
    })
    r++
    for (const row of t.rows) {
      const line = ws.getRow(r)
      row.forEach((v, i) => {
        const cell = line.getCell(i + 1)
        cell.value = v
        cell.font = font
        cell.border = border
        cell.alignment = { horizontal: i === 2 ? 'left' : 'center', vertical: 'middle' }
        if (i === 3) cell.numFmt = '@' // phone numbers keep their leading 0
      })
      r++
    }
    r++ // one empty row between carriers
  }
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = brotexGateFileName(purpose)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  return { tables: tables.length, rows: count }
}
