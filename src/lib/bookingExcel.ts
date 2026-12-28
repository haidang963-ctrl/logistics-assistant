// Internal Excel file of the booking list (any customer, Brotex included), as currently filtered on the Booking page.
// Gói 1 (docs/GOI-1-VA-GOI-2.md): ONE sheet "Tổng hợp", one row per vehicle trip.
//  * Normal booking: one row per vehicle; a booking without vehicles still gets one row.
//  * Brotex container: exactly 2 rows (Đóng hàng, Giao hàng) from the current (active) trip of each purpose,
//    i.e. the last driver; replaced / cancelled trips are not written.
// No prices, no profit, no internal notes. Times DD/MM/YYYY HH:mm in Vietnam time, written as text.
// "Chưa giao / Đã giao / Huỷ chuyến" only exists in this file: statuses in the app do not change.
// exceljs is loaded on demand (only when someone exports), so it does not slow down the app.
import { isOffline } from './offlineData'
import { supabase } from './supabase'
import { listBookings, route, type BookingFilter, type BookingListRow } from './bookings'
import { loadBrotexForBookings, type BrotexContainer, type UnitTrip } from './brotex'
import { typeLabel } from './labels'
import type { BookingStatus, BookingUnitRow, TransportType, TripPurpose } from './database.types'
import { fmtDate, fmtDateTime, vnToday } from './time'

/** Safety cap so a huge list cannot freeze the browser. */
export const EXPORT_MAX = 5000

export const SUMMARY_HEADER = ['Mã shipment', 'Ngày shipment', 'Loại V/C', 'Khách hàng', 'Tuyến', 'SL x Loại',
  'Nhà vận tải', 'Tài xế', 'Điện thoại', 'Biển số xe', 'Số cont', 'Khu vực đóng hàng', 'Mục đích', 'Bắt đầu',
  'Hoàn thành', 'Trạng thái', 'Số ngày neo', 'Kiểm hoá', 'Remark']
export const SUMMARY_WIDTHS = [16, 13, 11, 28, 36, 12, 22, 20, 13, 13, 14, 20, 16, 17, 17, 12, 12, 9, 40]

export const PURPOSE_TEXT: Record<TransportType, string> = {
  Export: 'Giao hàng xuất',
  Import: 'Giao hàng nhập',
  Domestic: 'Giao hàng',
  Other: 'Giao hàng',
}
const BRX_PURPOSE: Record<TripPurpose, string> = { pack: 'Đóng hàng', deliver: 'Giao hàng' }

export type ExcelStatus = 'Chưa giao' | 'Đã giao' | 'Huỷ chuyến'
const DONE: BookingStatus[] = ['Delivered', 'Completed']

export type UnitLite = Pick<BookingUnitRow, 'id' | 'booking_id' | 'seq' | 'vehicle_type' | 'container_no' | 'driver_name'
  | 'driver_phone' | 'truck_plate' | 'pickup_at' | 'delivery_at' | 'status' | 'notes'>
  & { packing_area?: string | null; inspection?: boolean | null; packed_at?: string | null; delivered_at?: string | null }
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
    const head = [b.booking_code, fmtDate(b.booking_date), typeLabel(b),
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
          u.container_no ?? '', u.packing_area || b.packing_area || '', PURPOSE_TEXT[b.transport_type] ?? '', fmtDateTime(u.packed_at ?? u.pickup_at),
          fmtDateTime(u.delivered_at ?? u.delivery_at), cancelled ? 'Huỷ chuyến' : DONE.includes(u.status) ? 'Đã giao' : 'Chưa giao',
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

/** Xe / cont, chặng của các shipment. Mất mạng: hỏi đúng danh sách đầy đủ đã tải sẵn rồi lọc trên máy */
async function loadDetails(orgId: string, ids: string[]) {
  const ask = isOffline() ? (await listBookings(orgId, {})).rows.map((b) => b.id) : ids
  const [units, brx] = await Promise.all([loadUnits(ask), loadBrotexForBookings(ask)])
  if (ask === ids) return { units, brx }
  const keep = new Set(ids), mine = (x: { booking_id: string }) => keep.has(x.booking_id)
  return { units: units.filter(mine), brx: { containers: brx.containers.filter(mine), trips: brx.trips.filter(mine) } }
}

export async function loadUnits(ids: string[]): Promise<UnitLite[]> {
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
export async function exportBookingExcel(orgId: string, f: BookingFilter): Promise<{ bookings: number; rows: number; note: string }> {
  const bookings = await loadAll(orgId, f)
  const ids = bookings.map((b) => b.id)
  const { units, brx } = await loadDetails(orgId, ids)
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
  return { bookings: bookings.length, rows: rows.length - 1, note: `Đã xuất ${bookings.length} shipment, ${rows.length - 1} dòng${isOffline() ? ' (mất mạng: chỉ trong 200 shipment mới nhất đã lưu)' : ''}` }
}

// ---------------------------------------------------------------------------------------------------------------
// Excel Brotex (giấy vào / ra cổng Brotex): date DD/MM/YY like Dang's sample.
/** "21/12/26" (Vietnam date, 2-digit year) */
export function fmtShortDate(iso: string | null | undefined): string {
  const d = fmtDate(iso)
  return d ? `${d.slice(0, 6)}${d.slice(8)}` : ''
}

// ---------------------------------------------------------------------------------------------------------------
// Excel Brotex THEO BOOKING (Dang 21/12): mỗi file = 1 booking.
//   Tên file: "DS ĐÓNG 1x40 (BROTEX-KHU B) 22.12.2026.xlsx" / "DS GIAO 1x40 (BROTEX-KHU B) 23.12.2026.xlsx"
//   (số cont × loại, khu vực đóng hàng, ngày đóng / ngày giao lấy từ booking; nhiều loại: "2x40+1x20").
//   Tiêu đề bảng "BROTEX - KHU B"; cột NGÀY ĐÓNG HÀNG (file giao: NGÀY GIAO HÀNG) và thêm cột LOẠI CONT.
export const BOOKING_GATE_HEADER = ['STT', 'NGÀY ĐÓNG HÀNG', 'TÊN TÀI XẾ', 'SĐT', 'SỐ XE', 'SỐ CONT', 'LOẠI CONT']
export const BOOKING_GATE_WIDTHS = [6, 16, 26, 14, 14, 16, 12]
export function bookingGateHeader(purpose: TripPurpose): string[] {
  return purpose === 'pack' ? BOOKING_GATE_HEADER : BOOKING_GATE_HEADER.map((h, i) => (i === 1 ? 'NGÀY GIAO HÀNG' : h))
}

/** "40'" / "40HC" / "Cont 40" → "40"; other types stay as written */
export function contSize(t: string | null | undefined): string {
  const m = (t ?? '').match(/(20|40|45)/)
  return m ? m[1] : (t ?? '').trim() || 'cont'
}

/** "1x40", "2x40+1x20" from the live vehicles of the booking (or the booking's own count × type when it has none) */
export function contMix(b: Pick<BookingListRow, 'unit_count' | 'vehicle_type'>, units: Pick<UnitLite, 'vehicle_type' | 'status'>[]): string {
  const live = units.filter((u) => u.status !== 'Cancelled')
  if (!live.length) return `${b.unit_count || 1}x${contSize(b.vehicle_type)}`
  const n = new Map<string, number>()
  for (const u of live) { const k = contSize(u.vehicle_type ?? b.vehicle_type); n.set(k, (n.get(k) ?? 0) + 1) }
  return [...n].map(([k, c]) => `${c}x${k}`).join('+')
}

export interface BookingGate { booking: BookingListRow; purpose: TripPurpose; title: string; fileName: string; label: string; rows: Cell[][] }

/** Pure: the gate list of ONE Brotex booking (active trips of that purpose), or null when no container has one. */
export function buildBrotexBookingGate(b: BookingListRow, units: UnitLite[], containers: ContLite[], trips: TripLite[],
  purpose: TripPurpose): BookingGate | null {
  if (b.status === 'Cancelled') return null
  const own = units.filter((u) => u.booking_id === b.id)
  const brotex = new Set(containers.map((c) => c.unit_id))
  const current = new Map<string, TripLite>()
  for (const t of trips) {
    if (t.state !== 'active' || t.purpose !== purpose || !brotex.has(t.unit_id)) continue
    const cur = current.get(t.unit_id)
    if (!cur || t.trip_no > cur.trip_no) current.set(t.unit_id, t)
  }
  // all containers of the booking in ONE table, by date then container number
  const rows = own.filter((u) => u.status !== 'Cancelled' && current.has(u.id))
    .map((u) => ({ u, t: current.get(u.id)! }))
    .sort((x, y) => (x.t.trip_at ?? '').localeCompare(y.t.trip_at ?? '') || (x.u.container_no ?? '').localeCompare(y.u.container_no ?? '') || x.u.seq - y.u.seq)
    .map(({ u, t }, n): Cell[] => [n + 1, fmtShortDate(t.trip_at), t.driver_name ?? '', t.driver_phone ?? '', t.truck_plate ?? '',
      u.container_no ?? '', contSize(u.vehicle_type ?? b.vehicle_type)])
  if (!rows.length) return null
  const rawArea = (b.packing_area || own.find((u) => u.packing_area)?.packing_area || '').trim()
  const area = rawArea.toUpperCase()
  const title = area ? `BROTEX - ${area}` : 'BROTEX'
  const firstTrip = trips.filter((t) => t.state === 'active' && t.purpose === purpose && own.some((u) => u.id === t.unit_id))
    .map((t) => t.trip_at).sort()[0] ?? null
  const day = purpose === 'pack' ? b.transport_at ?? firstTrip
    : own.find((u) => u.delivery_at && u.status !== 'Cancelled')?.delivery_at ?? firstTrip
  const mix = contMix(b, own)
  const date = fmtDate(day).replace(/\//g, '.')
  const safe = (x: string) => x.replace(/[\\/:*?"<>|]/g, '-')
  const fileName = safe(`DS ${purpose === 'pack' ? 'ĐÓNG' : 'GIAO'} ${mix} (${area ? `BROTEX-${area}` : 'BROTEX'})${date ? ` ${date}` : ''}`) + '.xlsx'
  const label = [b.booking_code, mix, rawArea, date.slice(0, 5).replace('.', '/')].filter(Boolean).join(' · ')
  return { booking: b, purpose, title, fileName, label, rows }
}

/** Brotex bookings in the list that have containers dispatched for this purpose (for the picker). */
export async function loadBrotexBookingGates(orgId: string, f: BookingFilter, purpose: TripPurpose): Promise<BookingGate[]> {
  const bookings = await loadAll(orgId, f)
  const ids = bookings.map((b) => b.id)
  const { units, brx } = await loadDetails(orgId, ids)
  const brotex = new Set(brx.containers.map((c) => c.booking_id))
  const list = bookings.filter((b) => brotex.has(b.id))
  return list.map((b) => buildBrotexBookingGate(b, units, brx.containers, brx.trips, purpose)).filter((g): g is BookingGate => !!g)
}

/** Writes the workbook of one booking and starts the download. */
export async function downloadBookingGate(g: BookingGate): Promise<void> {
  const header = bookingGateHeader(g.purpose)
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  const ws = wb.addWorksheet(g.purpose === 'pack' ? 'Đóng hàng' : 'Giao hàng', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  BOOKING_GATE_WIDTHS.forEach((w, i) => { ws.getColumn(i + 1).width = w })
  const thin = { style: 'thin' as const }
  const border = { top: thin, left: thin, bottom: thin, right: thin }
  const font = { name: 'Times New Roman', size: 12 }
  ws.mergeCells(1, 1, 1, header.length)
  const title = ws.getCell(1, 1)
  title.value = g.title
  title.font = { ...font, bold: true, size: 13 }
  title.alignment = { horizontal: 'center', vertical: 'middle' }
  for (let c = 1; c <= header.length; c++) ws.getCell(1, c).border = border
  ws.getRow(1).height = 22
  header.forEach((h, i) => {
    const cell = ws.getRow(2).getCell(i + 1)
    cell.value = h
    cell.font = { ...font, bold: true }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = border
  })
  g.rows.forEach((row, n) => {
    const line = ws.getRow(n + 3)
    row.forEach((v, i) => {
      const cell = line.getCell(i + 1)
      cell.value = v
      cell.font = font
      cell.border = border
      cell.alignment = { horizontal: i === 2 ? 'left' : 'center', vertical: 'middle' }
      if (i === 3) cell.numFmt = '@'
    })
  })
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = g.fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
