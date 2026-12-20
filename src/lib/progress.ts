// Tiến độ từng booking (docs/TIEN-DO-BOOKING-DE-XUAT.md), bản gọn dùng ở Tổng quan (U1).
// Chỉ đọc dữ liệu có sẵn: trạng thái xe, tài xế / biển số, giai đoạn cont Brotex, lần điều xe đóng hàng.
import type { BrotexContainerRow } from './database.types'
import { addDays, vnToday } from './time'

/** 7 bước Brotex; booking thường bỏ "Chờ đóng hàng", "Đóng hàng xong" (5 bước) */
export const STEPS_BROTEX = ['Chưa điều xe', 'Đã điều xe', 'Chờ đóng hàng', 'Đóng hàng xong', 'Chờ giao', 'Đang giao', 'Đã giao']
export const STEPS_NORMAL = ['Chưa điều xe', 'Đã điều xe', 'Chờ giao', 'Đang giao', 'Đã giao']

export interface ProgUnit { id: string; status: string; truck_plate: string | null; driver_name: string | null }
type Cont = Pick<BrotexContainerRow, 'unit_id' | 'stage'>

const DONE = ['Delivered', 'Completed']

/** Current step of one Brotex container (0-based; 7 = all done) */
export function contStep(u: ProgUnit, c: Cont, hasPackTrip: boolean): number {
  if (c.stage === 'delivered' || DONE.includes(u.status)) return 7
  if (u.status === 'In Transit') return 5
  if (c.stage === 'waiting_delivery') return 4
  if (c.stage === 'packed' || c.stage === 'waiting_co') return 3
  return hasPackTrip ? 2 : 0
}
/** Current step of one ordinary vehicle (0-based; 5 = all done) */
export function unitStep(u: ProgUnit): number {
  if (DONE.includes(u.status)) return 5
  if (u.status === 'In Transit') return 3
  if (u.status === 'Dispatched' || (u.truck_plate && u.driver_name)) return 2
  return 0
}

const CONT_TEXT = ['chưa điều xe', '', 'chờ đóng hàng', 'đã đóng', 'chờ giao', 'đang giao', '', 'đã giao']
const UNIT_TEXT = ['chưa điều xe', '', 'chờ giao', 'đang giao', '', 'đã giao']

export interface BookingProgress {
  steps: string[]
  /** least advanced vehicle / container; steps.length = all done */
  step: number
  /** "1 neo chờ CO · 2 chờ đóng hàng · 1 đã giao" */
  summary: string
  label: string
  tone: 'late' | 'soon' | 'ok' | 'done'
  /** whole days late (> 0) for sorting */
  late: number
}

/** VN calendar days from today to the date of an ISO time (negative = past) */
function dayDiff(iso: string, today = vnToday()): number {
  const d = new Date(Date.parse(iso) + 7 * 3600e3).toISOString().slice(0, 10)
  let n = 0
  if (d === today) return 0
  const fwd = d > today
  for (let cur = today; cur !== d && Math.abs(n) < 400; cur = addDays(cur, fwd ? 1 : -1)) n += fwd ? 1 : -1
  return n
}

export function bookingProgress(transportAt: string | null, units: ProgUnit[], conts: Cont[], packTrips: Set<string>, today = vnToday()): BookingProgress {
  const live = units.filter((u) => u.status !== 'Cancelled')
  const byUnit = new Map(conts.map((c) => [c.unit_id, c]))
  const brotex = live.some((u) => byUnit.has(u.id))
  const steps = brotex ? STEPS_BROTEX : STEPS_NORMAL
  const counts = new Map<string, number>()
  let step = live.length ? steps.length : 0
  for (const u of live) {
    const c = byUnit.get(u.id)
    const s = c ? contStep(u, c, packTrips.has(u.id)) : unitStep(u)
    step = Math.min(step, s)
    const t = c ? (c.stage === 'waiting_co' && s === 3 ? 'neo chờ CO' : CONT_TEXT[s]) : UNIT_TEXT[s]
    if (t) counts.set(t, (counts.get(t) ?? 0) + 1)
    else counts.set(steps[s].toLowerCase(), (counts.get(steps[s].toLowerCase()) ?? 0) + 1)
  }
  const summary = live.length ? [...counts].map(([t, n]) => `${n} ${t}`).join(' · ') : 'chưa có xe'
  if (live.length && step >= steps.length) return { steps, step, summary, label: 'Đã giao', tone: 'done', late: 0 }
  if (!transportAt) return { steps, step, summary, label: 'Chưa có ngày', tone: 'soon', late: 0 }
  const d = dayDiff(transportAt, today)
  // Trễ: đã qua ngày làm hàng mà còn xe chưa điều
  if (d < 0 && step === 0) return { steps, step, summary, label: `Trễ ${-d} ngày: chưa điều xe`, tone: 'late', late: -d }
  if (d < 0) return { steps, step, summary, label: 'Đang làm', tone: 'ok', late: 0 }
  if (d === 0) return { steps, step, summary, label: 'Làm hàng hôm nay', tone: 'soon', late: 0 }
  return { steps, step, summary, label: `Còn ${d} ngày`, tone: d <= 1 ? 'soon' : 'ok', late: 0 }
}
