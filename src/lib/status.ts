import type { BookingStatus } from './database.types'
import { STATUS_LABEL } from './labels'

/**
 * Booking status vs unit (xe/container) status — the rule used everywhere in the app.
 *
 * - Unit status: the real operating state of ONE vehicle/container. Each unit is updated on its own
 *   (dispatch quick update or the booking form). Updating one unit never changes another unit.
 * - Booking status (Dang 21/12): follows its units automatically for what the user sees
 *   (Chưa giao / Đã giao / Huỷ chuyến) — see autoBookingStatus. Staff can still set it by hand.
 * - Unit progress (derived, read-only, never stored): computed from the units so the UI can show
 *   "2/3 xe đã giao" and warn when the booking status does not match its units.
 *   Cancelled units are ignored; the progress stage is the stage of the LEAST advanced active unit
 *   (a booking is only "delivered" when every active unit is delivered).
 */

/** Operating order, Cancelled is outside the flow */
export const FLOW: BookingStatus[] = ['New', 'Pending', 'Confirmed', 'Dispatched', 'In Transit', 'Delivered', 'Completed']
const rank = (s: BookingStatus) => FLOW.indexOf(s)
const DELIVERED_RANK = rank('Delivered')

export interface UnitProgress {
  total: number
  active: number // not cancelled
  cancelled: number
  delivered: number // Delivered or Completed (active units only)
  /** Least advanced active unit status; 'Cancelled' when every unit is cancelled; null without units */
  stage: BookingStatus | null
}

export function unitProgress(units: { status: string }[]): UnitProgress {
  const statuses = units.map((u) => u.status as BookingStatus)
  const active = statuses.filter((s) => s !== 'Cancelled')
  const delivered = active.filter((s) => rank(s) >= DELIVERED_RANK).length
  let stage: BookingStatus | null = null
  if (statuses.length) stage = active.length ? active.reduce((a, s) => (rank(s) < rank(a) ? s : a)) : 'Cancelled'
  return { total: statuses.length, active: active.length, cancelled: statuses.length - active.length, delivered, stage }
}

/** Short summary such as "2/3 xe đã giao · 1 xe huỷ" (empty when the booking has no units) */
export function progressText(p: UnitProgress): string {
  if (!p.total) return ''
  if (!p.active) return `${p.total}/${p.total} xe đã huỷ`
  return `${p.delivered}/${p.active} xe đã giao${p.cancelled ? ` · ${p.cancelled} xe huỷ` : ''}`
}

/** Count per status, in flow order, e.g. [["Delivered", 1], ["In Transit", 2]] */
export function statusCounts(units: { status: string }[]): [BookingStatus, number][] {
  const m = new Map<BookingStatus, number>()
  for (const u of units) m.set(u.status as BookingStatus, (m.get(u.status as BookingStatus) ?? 0) + 1)
  return [...FLOW, 'Cancelled' as BookingStatus].filter((s) => m.has(s)).map((s) => [s, m.get(s)!])
}

export interface StatusNote {
  level: 'warn' | 'info'
  text: string
  /** Booking status that would match the units (offered as an explicit button) */
  suggest: BookingStatus | null
}

/** Explains a mismatch between the booking status and its units; null when they agree */
export function statusMismatch(booking: BookingStatus, units: { status: string }[]): StatusNote | null {
  const p = unitProgress(units)
  if (!p.stage) return null
  const label = (s: BookingStatus) => STATUS_LABEL[s]
  const notDelivered = p.active - p.delivered

  if (booking === 'Cancelled') {
    return p.active
      ? { level: 'warn', text: `Shipment đã huỷ nhưng còn ${p.active} xe chưa huỷ. Hãy huỷ từng xe hoặc đổi lại trạng thái shipment.`, suggest: null }
      : null
  }
  if (p.stage === 'Cancelled') {
    return { level: 'warn', text: 'Tất cả xe của shipment đã huỷ nhưng shipment vẫn đang hoạt động.', suggest: 'Cancelled' }
  }
  if (rank(booking) >= DELIVERED_RANK && notDelivered > 0) {
    return { level: 'warn', text: `Shipment ở trạng thái “${label(booking)}” nhưng còn ${notDelivered} xe chưa giao.`, suggest: p.stage }
  }
  if (rank(booking) < DELIVERED_RANK && notDelivered === 0) {
    return { level: 'info', text: `Tất cả xe đã giao. Có thể cập nhật shipment sang “${label(p.stage)}”.`, suggest: p.stage }
  }
  if (rank(booking) < rank(p.stage)) {
    return { level: 'info', text: `Mọi xe đã ít nhất ở bước “${label(p.stage)}”, shipment vẫn là “${label(booking)}”.`, suggest: p.stage }
  }
  return null
}

/**
 * Dang 21/12: trạng thái booking tự chạy theo xe (chỉ phần người dùng nhìn thấy: Chưa giao / Đã giao / Huỷ chuyến).
 * - Mọi xe huỷ → Cancelled. Mọi xe còn chạy đã giao → Delivered.
 * - Booking đang "Đã giao" mà còn xe chưa giao → về giai đoạn của xe chậm nhất.
 * - Booking huỷ tay thì giữ nguyên. Trả về null khi không cần đổi.
 */
export function autoBookingStatus(booking: BookingStatus, units: { status: string }[]): BookingStatus | null {
  const p = unitProgress(units)
  if (!p.stage || booking === 'Cancelled') return null
  if (p.stage === 'Cancelled') return 'Cancelled'
  const done = rank(booking) >= DELIVERED_RANK
  if (p.delivered === p.active) return done ? null : 'Delivered'
  return done ? p.stage : null
}
