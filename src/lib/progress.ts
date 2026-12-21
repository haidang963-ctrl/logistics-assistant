// Tiến độ từng booking (docs/TIEN-DO-BOOKING-DE-XUAT.md), bản gọn dùng ở Tổng quan (U1).
// Chỉ đọc dữ liệu có sẵn: trạng thái xe, tài xế / biển số, giai đoạn cont Brotex, lần điều xe đóng hàng.
import type { BrotexContainerRow, ContStage } from './database.types'
import { addDays, vnToday } from './time'

/** 7 bước chung cho xe thường và cont Brotex (Dang chốt 21/12, migration 0016).
 *  "Chờ kiểm hoá" và "Neo chờ CO" là bước tuỳ chọn: không có thì xe nhảy qua. */
export const STEPS = ['Chưa điều xe', 'Chờ đóng hàng', 'Đã đóng hàng', 'Chờ kiểm hoá', 'Neo chờ CO', 'Đang giao hàng', 'Đã giao hàng']
export const STEPS_BROTEX = STEPS
export const STEPS_NORMAL = STEPS
/** Giai đoạn tương ứng mỗi bước (bước 0 = chưa điều xe, không phải giai đoạn) */
export const STEP_STAGE: (ContStage | null)[] = [null, 'waiting_pack', 'packed', 'waiting_inspection', 'waiting_co', 'waiting_delivery', 'delivered']

/** Nhập khẩu (Dang 21/12): Chờ lấy hàng → (Chờ kiểm hoá, khi tick kiểm hoá) → Đang giao hàng → Đã giao hàng */
export const stepsImport = (insp: boolean) => insp
  ? ['Chưa điều xe', 'Chờ lấy hàng', 'Chờ kiểm hoá', 'Đang giao hàng', 'Đã giao hàng']
  : ['Chưa điều xe', 'Chờ lấy hàng', 'Đang giao hàng', 'Đã giao hàng']
/** Bước trên thang 7 bước chung → bước nhập khẩu (đã đóng / neo CO không dùng: coi như đã lấy hàng) */
export function importStep(s7: number, insp: boolean): number {
  if (s7 >= 7) return insp ? 5 : 4
  if (s7 <= 1) return s7
  if (s7 <= 3) return 2
  return insp ? 3 : 2
}
export interface ProgOpts { importing?: boolean; insp?: boolean }

export interface ProgUnit { id: string; status: string; truck_plate: string | null; driver_name: string | null; cont_stage?: ContStage | null; inspection?: boolean | null }
type Cont = Pick<BrotexContainerRow, 'unit_id' | 'stage'>

const DONE = ['Delivered', 'Completed']

/** Giai đoạn của xe: cont Brotex / cột cont_stage; xe cũ chưa có thì suy từ trạng thái xe. */
export function unitStage(u: ProgUnit, c?: Pick<Cont, 'stage'>): ContStage {
  const s = c?.stage ?? u.cont_stage
  if (s) return s
  if (DONE.includes(u.status)) return 'delivered'
  if (u.status === 'In Transit') return 'waiting_delivery'
  return 'waiting_pack'
}

function stepOf(u: ProgUnit, stage: ContStage, dispatched: boolean): number {
  if (stage === 'delivered' || DONE.includes(u.status)) return 7
  if (stage === 'waiting_delivery' || u.status === 'In Transit') return 5
  const i = STEP_STAGE.indexOf(stage)
  if (i >= 2) return i
  return dispatched ? 1 : 0
}
/** Current step of one Brotex container (0-based; 7 = all done) */
export function contStep(u: ProgUnit, c: Cont, hasPackTrip: boolean): number {
  return stepOf(u, unitStage(u, c), hasPackTrip)
}
/** Current step of one ordinary vehicle (0-based; 7 = all done) */
export function unitStep(u: ProgUnit): number {
  return stepOf(u, unitStage(u), u.status === 'Dispatched' || !!(u.truck_plate && u.driver_name))
}

const STEP_TEXT = ['chưa điều xe', 'chờ đóng hàng', 'đã đóng hàng', 'chờ kiểm hoá', 'neo chờ CO', 'đang giao hàng', '', 'đã giao']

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

export function bookingProgress(transportAt: string | null, units: ProgUnit[], conts: Cont[], packTrips: Set<string>, today = vnToday(), importing = false): BookingProgress {
  const live = units.filter((u) => u.status !== 'Cancelled')
  const byUnit = new Map(conts.map((c) => [c.unit_id, c]))
  // Nhập khẩu (trừ cont Brotex, vẫn theo đóng / giao): bước riêng
  const imp = importing && !live.some((u) => byUnit.has(u.id))
  const insp = imp && live.some((u) => u.inspection || u.cont_stage === 'waiting_inspection')
  const steps = imp ? stepsImport(insp) : STEPS
  const counts = new Map<string, number>()
  let step = live.length ? steps.length : 0
  for (const u of live) {
    const c = byUnit.get(u.id)
    const s7 = c ? contStep(u, c, packTrips.has(u.id)) : unitStep(u)
    const s = imp ? importStep(s7, insp) : s7
    step = Math.min(step, s)
    const t = imp ? (s >= steps.length ? 'đã giao' : steps[s].toLowerCase()) : STEP_TEXT[s]
    counts.set(t, (counts.get(t) ?? 0) + 1)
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
  packed_at?: string | null
  delivered_at?: string | null
}
export interface TlCont { unit_id: string; stage: BrotexContainerRow['stage']; packed_at: string | null; delivered_at: string | null; anchor_days: number | null }
export interface TlTrip { id?: string; version?: number; unit_id: string; purpose: 'pack' | 'deliver'; trip_at: string; driver_name: string | null; driver_phone: string | null; truck_plate: string | null; supplier_name: string | null }

export interface Timeline {
  unit: TlUnit
  brotex: boolean
  steps: string[]
  step: number
  /** Nhập khẩu: bước lấy hàng thay cho đóng hàng */
  importing: boolean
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
  /** current stage (derived from the status for old vehicles) and the recorded packing / delivery times */
  stage: ContStage
  packedAt: string | null
  deliveredAt: string | null
}

const vnDate = (iso: string) => new Date(Date.parse(iso) + 7 * 3600e3).toISOString().slice(0, 10)

export function unitTimeline(u: TlUnit, c: TlCont | undefined, trips: TlTrip[], today = vnToday(), opts: ProgOpts = {}): Timeline {
  const pack = trips.find((t) => t.unit_id === u.id && t.purpose === 'pack')
  const deliver = trips.find((t) => t.unit_id === u.id && t.purpose === 'deliver')
  const brotex = !!c
  const importing = !!opts.importing && !brotex
  const insp = opts.insp ?? (!!u.inspection || u.cont_stage === 'waiting_inspection')
  const steps = importing ? stepsImport(insp) : STEPS
  const s7 = c ? contStep(u, c, !!pack) : unitStep(u)
  const step = importing ? importStep(s7, insp) : s7
  const done = step >= steps.length
  const packedAt = c?.packed_at ?? u.packed_at ?? null
  let text = done ? 'Đã giao' : steps[step]
  // Số ngày neo chỉ hiện khi xe đang ở bước Neo chờ CO (Brotex: số từ database; xe thường: từ ngày đóng tới hôm nay)
  if (!importing && step === 4) {
    const n = c ? c.anchor_days : packedAt ? Math.max(0, Math.round((Date.parse(today) - Date.parse(vnDate(packedAt))) / 864e5)) : null
    text = `Neo chờ CO${n ? ` ${n} ngày` : ''}`
  }
  const packDone = s7 >= 2
  const delDone = done
  const packAt = packedAt ?? pack?.trip_at ?? u.pickup_at
  const delAt = (c?.delivered_at ?? u.delivered_at) ?? deliver?.trip_at ?? u.delivery_at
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
    label = step === 0 ? `Trễ ${late} ngày: chưa điều xe` : `Trễ ${late} ngày: ${importing ? 'chưa pickup' : 'chưa đóng xong'}`
  } else if (delAt && diff(delAt) < 0) { late = -diff(delAt); tone = 'late'; label = `Trễ giao ${late} ngày` }
  else if (delAt) { const d = diff(delAt); label = d === 0 ? 'Giao hôm nay' : `Còn ${d} ngày giao`; tone = d <= 1 ? 'soon' : 'ok' }
  else if (packAt) { const d = diff(packAt); const w = importing ? 'pickup' : 'đóng'; label = d === 0 ? `${importing ? 'Pickup' : 'Đóng'} hôm nay` : `Còn ${d} ngày ${w}`; tone = d <= 1 ? 'soon' : 'ok' }
  return { unit: u, brotex, importing, steps, step, text, packAt, packDone, delAt, delDone, pos, label, tone, late, pack, deliver,
    stage: unitStage(u, c), packedAt, deliveredAt: c?.delivered_at ?? u.delivered_at ?? null }
}
