// Internal Brotex Excel file (2 sheets). No prices, no profit. Times DD/MM/YYYY HH:mm in Vietnam time,
// written as text so Excel never shifts them to the computer's time zone or locale.
// exceljs is loaded on demand (only when someone exports), so it does not slow down the app.
import { PURPOSE_LABEL, STAGE_LABEL, TRIP_STATE_LABEL, loadBrotexExport, type BrotexContainer, type UnitTrip } from './brotex'
import { fmtDate, fmtDateTime, vnToday } from './time'

export interface BrotexSheets {
  summary: (string | number)[][] // header + rows
  trips: (string | number)[][]
}

export const SUMMARY_HEADER = ['Booking', 'Ngày booking', 'Số cont', 'Seal', 'Loại cont', 'Trạng thái',
  'Ngày đóng', 'Ngày giao', 'Số lần điều xe', 'Số ngày neo', 'Ghi chú neo']
export const TRIPS_HEADER = ['Booking', 'Số cont', 'Lần', 'Mục đích', 'Ngày giờ', 'Nhà vận tải', 'Tài xế', 'Điện thoại',
  'Biển số', 'Trạng thái', 'Ghi chú']

/** Pure: rows of both sheets. The anchor days come from the database view, never recalculated here. */
export function buildBrotexSheets(containers: BrotexContainer[], trips: UnitTrip[]): BrotexSheets {
  const byUnit = new Map(containers.map((c) => [c.unit_id, c]))
  const contName = (c: BrotexContainer) => c.container_no || `#${c.seq}`
  const summary = containers.map((c) => [
    c.booking_code, fmtDate(c.booking_date), contName(c), c.seal_no ?? '', c.vehicle_type ?? '',
    STAGE_LABEL[c.stage], fmtDateTime(c.packed_at), fmtDateTime(c.delivered_at), c.trip_count,
    c.anchor_days ?? '', c.anchor_days == null ? '' : c.anchor_provisional ? 'tạm tính' : 'đã chốt',
  ])
  const tripRows = trips
    .filter((t) => byUnit.has(t.unit_id))
    .sort((a, z) => {
      const ca = byUnit.get(a.unit_id)!, cz = byUnit.get(z.unit_id)!
      return ca.booking_code.localeCompare(cz.booking_code) || ca.seq - cz.seq || a.trip_no - z.trip_no
    })
    .map((t) => {
      const c = byUnit.get(t.unit_id)!
      return [c.booking_code, contName(c), t.trip_no, PURPOSE_LABEL[t.purpose], fmtDateTime(t.trip_at), t.supplier_name ?? '',
        t.driver_name ?? '', t.driver_phone ?? '', t.truck_plate ?? '', TRIP_STATE_LABEL[t.state], t.notes ?? '']
    })
  return { summary: [SUMMARY_HEADER, ...summary], trips: [TRIPS_HEADER, ...tripRows] }
}

export function brotexFileName(from: string, to: string): string {
  const d = (s: string) => (s ? fmtDate(s).replace(/\//g, '-') : '')
  const range = from || to ? `_${d(from) || 'dau'}_den_${d(to) || 'nay'}` : ''
  return `BROTEX_NOI-BO${range}_xuat-${fmtDate(vnToday()).replace(/\//g, '-')}.xlsx`
}

/** Builds the workbook in the browser and starts the download. Returns the row counts for the message. */
export async function exportBrotexExcel(orgId: string, from: string, to: string): Promise<{ containers: number; trips: number }> {
  const { containers, trips } = await loadBrotexExport(orgId, from, to)
  const sheets = buildBrotexSheets(containers, trips)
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
  add('Tổng hợp container', sheets.summary, [16, 13, 15, 13, 10, 18, 17, 17, 14, 13, 12])
  add('Lịch sử điều xe', sheets.trips, [16, 15, 6, 11, 17, 24, 20, 14, 13, 15, 40])
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = brotexFileName(from, to)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  return { containers: containers.length, trips: sheets.trips.length - 1 }
}
