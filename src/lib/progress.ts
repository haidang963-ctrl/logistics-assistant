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

// ---------------------------------------------------------------------------
// U2: tiến độ từng cont / xe có ngày (Current Booking → "Xem chi tiết tiến độ")
// ---------------------------------------------------------------------------
export interface TlUnit extends ProgUnit {
  version?: number
  seq: number
  container_no: string | null
  driver_phone: string | null
  pickup_at: string | null
  delivery_at: string | null
  inspection?: boolean
}
export interface TlCont { unit_id: string; stage: BrotexContainerRow['stage']; packed_at: string | null; delivered_at: string | null; anchor_days: number | null }
export interface TlTrip { id?: string; version?: number; unit_id: string; purpose: 'pack' | 'deliver'; trip_at: string; driver_name: string | null; driver_phone: string | null; truck_plate: string | null; supplier_name: string | null }

export interface Timeline {
  unit: TlUnit
  brotex: boolean
  steps: string[]
  step: number
  /** current step text for the summary line */
  text: string
  packAt: string | null
  packDone: boolean
  delAt: string | null
  delDone: boolean
  /** today's position on the pack → delivery bar, 0–100 */
  pos: number
  label: string
  tone: BookingProgress['tone']
  late: number
  pack?: TlTrip
  deliver?: TlTrip
}

const vnDate = (iso: string) => new Date(Date.parse(iso) + 7 * 3600e3).toISOString().slice(0, 10)

export function unitTimeline(u: TlUnit, c: TlCont | undefined, trips: TlTrip[], today = vnToday()): Timeline {
  const pack = trips.find((t) => t.unit_id === u.id && t.purpose === 'pack')
  const deliver = trips.find((t) => t.unit_id === u.id && t.purpose === 'deliver')
  const brotex = !!c
  const steps = brotex ? STEPS_BROTEX : STEPS_NORMAL
  const step = c ? contStep(u, c, !!pack) : unitStep(u)
  const done = step >= steps.length
  let text = done ? 'Đã giao' : steps[step]
  if (c?.stage === 'waiting_co' && step === 3) text = `Neo chờ CO${c.anchor_days ? ` ${c.anchor_days} ngày` : ''}`
  if (step === 2 && brotex) text = 'Đang đóng hàng'
  const packDone = brotex ? step >= 3 : step >= 3
  const delDone = done
  const packAt = (brotex ? c?.packed_at ?? pack?.trip_at : null) ?? u.pickup_at
  const delAt = (brotex ? c?.delivered_at ?? deliver?.trip_at : null) ?? u.delivery_at
  // position of today between pack and delivery dates
  let pos = done ? 100 : 0
  if (!done && packAt && delAt) {
    const a = Date.parse(vnDate(packAt)), b = Date.parse(vnDate(delAt)), t = Date.parse(today)
    pos = b > a ? Math.max(0, Math.min(100, Math.round(((t - a) / (b - a)) * 100))) : (t >= b ? 100 : 0)
  }
  const diff = (iso: string) => Math.round((Date.parse(vnDate(iso)) - Date.parse(today)) / 864e5)
  let label = 'Chưa có ngày', tone: Timeline['tone'] = 'soon', late = 0
  if (done) { label = delAt ? `Đã giao ${vnDate(delAt).slice(8, 10)}/${vnDate(delAt).slice(5, 7)}` : 'Đã giao'; tone = 'done' }
  else if (!packDone && packAt && diff(packAt) < 0) {
    late = -diff(packAt); tone = 'late'
    label = step === 0 ? `Trễ ${late} ngày: chưa điều xe` : `Trễ ${late} ngày: chưa đóng xong`
  } else if (delAt && diff(delAt) < 0) { late = -diff(delAt); tone = 'late'; label = `Trễ giao ${late} ngày` }
  else if (delAt) { const d = diff(delAt); label = d === 0 ? 'Giao hôm nay' : `Còn ${d} ngày giao`; tone = d <= 1 ? 'soon' : 'ok' }
  else if (packAt) { const d = diff(packAt); label = d === 0 ? 'Đóng hôm nay' : `Còn ${d} ngày đóng`; tone = d <= 1 ? 'soon' : 'ok' }
  return { unit: u, brotex, steps, step, text, packAt, packDone, delAt, delDone, pos, label, tone, late, pack, deliver }
}
