// Phase 2B-1: calendar (day / week / month) of reminders by Deadline + vehicle pickup / delivery times.
// Every day is a Vietnam calendar day (00:00 +07:00), whatever the device time zone. No calendar library.
import { isOffline, needSpan, offlineSpans } from './offlineData'
import { supabase } from './supabase'
import type { BookingStatus, ReminderKind } from './database.types'
import { isOverdue, loadRemindersWide, type ReminderItem } from './reminders'
import { addDays, splitVn, vnDayStart } from './time'

export type CalView = 'day' | 'week' | 'month'
export const VIEW_PARAM: Record<CalView, string> = { day: 'ngay', week: 'tuan', month: 'thang' }
export const viewFromParam = (p: string | null): CalView => p === 'ngay' ? 'day' : p === 'tuan' ? 'week' : 'month'

export const WEEKDAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const WEEKDAY_LONG = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật']

/** Monday = 0 … Sunday = 6, for a "YYYY-MM-DD" date (computed in UTC: no device time zone involved) */
export function weekdayIndex(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
}
export const weekStart = (date: string) => addDays(date, -weekdayIndex(date))
export const monthStart = (date: string) => `${date.slice(0, 7)}-01`
export function addMonths(date: string, n: number): string {
  const y = +date.slice(0, 4), m = +date.slice(5, 7) - 1 + n
  const first = new Date(Date.UTC(y, m, 1))
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const d = Math.min(+date.slice(8, 10), last)
  return `${first.toISOString().slice(0, 8)}${String(d).padStart(2, '0')}`
}

/** Days shown for a view: month = whole Monday-to-Sunday weeks covering the month (5 or 6 weeks) */
export function viewDays(view: CalView, date: string): string[] {
  if (view === 'day') return [date]
  if (view === 'week') return Array.from({ length: 7 }, (_, i) => addDays(weekStart(date), i))
  const first = monthStart(date)
  const start = weekStart(first)
  const nextMonth = addMonths(first, 1)
  const days: string[] = []
  for (let d = start; d < nextMonth || weekdayIndex(d) !== 0; d = addDays(d, 1)) days.push(d)
  return days
}

/** Move back / forward one day, week or month */
export const shiftDate = (view: CalView, date: string, n: number) =>
  view === 'day' ? addDays(date, n) : view === 'week' ? addDays(date, 7 * n) : addMonths(date, n)

const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
export function viewTitle(view: CalView, date: string): string {
  if (view === 'day') return `${WEEKDAY_LONG[weekdayIndex(date)]} ${dmy(date)}`
  if (view === 'week') {
    const s = weekStart(date), e = addDays(s, 6)
    return `${dmy(s).slice(0, 5)} – ${dmy(e)}`
  }
  return `Tháng ${+date.slice(5, 7)}/${date.slice(0, 4)}`
}
export const dayLabel = (d: string) => `${WEEKDAY_LONG[weekdayIndex(d)]} ${dmy(d)}`

/** Vietnam date of a timestamp */
export const vnDayOf = (iso: string) => splitVn(iso).date

// ---------- Events --------------------------------------------------------------

export type VehicleKind = 'pickup' | 'delivery' | 'transport'
export const VEHICLE_LABEL: Record<VehicleKind, string> = { pickup: 'Lấy hàng', delivery: 'Giao hàng', transport: 'Vận chuyển' }

/** Ô lịch hẹp trên laptop: động từ ngắn + tên khách */
const VEHICLE_SHORT: Record<VehicleKind, string> = { pickup: 'Lấy', delivery: 'Giao', transport: 'Chạy' }

export type CalEvent =
  | { type: 'reminder'; key: string; at: string | null; day: string; reminder: ReminderItem; overdue: boolean }
  | { type: 'vehicle'; key: string; at: string; day: string; kind: VehicleKind; bookingId: string; title: string; short: string; sub: string }

export interface VehicleTime {
  unitId: string | null
  kind: VehicleKind
  at: string
  bookingId: string
  bookingCode: string
  customerName: string
  customerId: string | null
  seq: number | null
  unitTotal: number
  containerNo: string | null
  truckPlate: string | null
}

export function reminderEvents(items: ReminderItem[], now = Date.now()): CalEvent[] {
  return items.filter((r) => r.due_at).map((r) => ({
    type: 'reminder' as const, key: `r-${r.id}`, at: r.due_at, day: vnDayOf(r.due_at!), reminder: r, overdue: isOverdue(r, now),
  }))
}

export function vehicleEvents(list: VehicleTime[]): CalEvent[] {
  return list.map((v) => ({
    type: 'vehicle' as const, key: `v-${v.kind}-${v.unitId ?? v.bookingId}`, at: v.at, day: vnDayOf(v.at), kind: v.kind,
    bookingId: v.bookingId,
    title: `${VEHICLE_LABEL[v.kind]} · ${v.bookingCode}${v.seq !== null && v.unitTotal > 1 ? ` · Xe ${v.seq}/${v.unitTotal}` : ''}`,
    short: `${VEHICLE_SHORT[v.kind]} · ${v.customerName || v.bookingCode}`,
    sub: [v.customerName, v.containerNo, v.truckPlate].filter(Boolean).join(' · '),
  }))
}

/**
 * Order inside one day: overdue reminders first, then by time; at the same time reminders before vehicles.
 */
export function sortDay(events: CalEvent[]): CalEvent[] {
  const rank = (e: CalEvent) => (e.type === 'reminder' && e.overdue ? 0 : 1)
  return [...events].sort((a, b) => rank(a) - rank(b) || (a.at ?? '').localeCompare(b.at ?? '') ||
    (a.type === b.type ? 0 : a.type === 'reminder' ? -1 : 1) || a.key.localeCompare(b.key))
}

export function groupByDay(events: CalEvent[]): Map<string, CalEvent[]> {
  const m = new Map<string, CalEvent[]>()
  for (const e of events) {
    const list = m.get(e.day)
    if (list) list.push(e); else m.set(e.day, [e])
  }
  for (const [k, v] of m) m.set(k, sortDay(v))
  return m
}

export interface CalFilter { who: string; me: string; kind: string; customer: string }
/** Same rules as the Nhắc việc page: owner = person in charge, or the creator when nobody is in charge */
export function matchReminder(r: ReminderItem, f: CalFilter): boolean {
  const owner = r.assigned_to ?? r.created_by
  if (f.who === 'me' && owner !== f.me) return false
  if (f.who !== 'me' && f.who !== 'all' && owner !== f.who) return false
  if (f.kind && r.kind !== (f.kind as ReminderKind)) return false
  if (f.customer && r.customer_id !== f.customer) return false
  return true
}

// ---------- Data access ---------------------------------------------------------

const R_SELECT = '*, bookings(booking_code, customer_name), booking_units(seq, container_no, truck_plate), customers(name)'

/** Reminders whose Deadline falls in [from, to] (Vietnam dates). Completed / cancelled only when asked. */
export async function loadCalendarReminders(orgId: string, from: string, to: string, withClosed: boolean): Promise<ReminderItem[]> {
  if (isOffline()) {
    needSpan(offlineSpans().cal, from, to)
    return (await loadRemindersWide(orgId)).filter((r) => { const d = r.due_at ? splitVn(r.due_at).date : ''; return d >= from && d <= to && (withClosed || r.status === 'open') })
  }
  let q = supabase.from('reminders').select(R_SELECT).eq('org_id', orgId)
    .gte('due_at', vnDayStart(from)).lt('due_at', vnDayStart(addDays(to, 1)))
  if (!withClosed) q = q.eq('status', 'open')
  const { data, error } = await q.order('due_at').limit(3000)
  if (error) throw error
  return (data ?? []) as unknown as ReminderItem[]
}

type UnitJoin = {
  id: string; seq: number; status: BookingStatus; pickup_at: string | null; delivery_at: string | null
  packed_at?: string | null; delivered_at?: string | null
  container_no: string | null; truck_plate: string | null
  bookings: { id: string; booking_code: string; customer_name: string; customer_id: string | null; status: BookingStatus; unit_count: number }
}

/**
 * Vehicle times in [from, to]: each unit's pickup and delivery time; a booking without any unit shows its transport time.
 * Cancelled bookings and cancelled units are left out. View only.
 */
export async function loadVehicleTimes(orgId: string, from: string, to: string): Promise<VehicleTime[]> {
  const s = offlineSpans().cal
  if (isOffline() && (from !== s.from || to !== s.to)) {
    needSpan(s, from, to)
    return (await loadVehicleTimes(orgId, s.from, s.to)).filter((v) => { const d = splitVn(v.at).date; return d >= from && d <= to })
  }
  const start = vnDayStart(from), end = vnDayStart(addDays(to, 1))
  const cols = 'id, seq, status, pickup_at, delivery_at, packed_at, delivered_at, container_no, truck_plate, bookings!inner(id, booking_code, customer_name, customer_id, status, unit_count)'
  const [p, d, b] = await Promise.all([
    // Dang 22/12: giờ thực tế (đã đóng / đã giao) nếu có, chưa có thì giờ kế hoạch
    supabase.from('booking_units').select(cols).eq('org_id', orgId)
      .or(`and(packed_at.gte.${start},packed_at.lt.${end}),and(packed_at.is.null,pickup_at.gte.${start},pickup_at.lt.${end})`)
      .neq('bookings.status', 'Cancelled').limit(3000),
    supabase.from('booking_units').select(cols).eq('org_id', orgId)
      .or(`and(delivered_at.gte.${start},delivered_at.lt.${end}),and(delivered_at.is.null,delivery_at.gte.${start},delivery_at.lt.${end})`)
      .neq('bookings.status', 'Cancelled').limit(3000),
    supabase.from('bookings').select('id, booking_code, customer_name, customer_id, transport_at, booking_units(id)').eq('org_id', orgId)
      .gte('transport_at', start).lt('transport_at', end).neq('status', 'Cancelled').limit(3000),
  ])
  if (p.error) throw p.error
  if (d.error) throw d.error
  if (b.error) throw b.error
  const out: VehicleTime[] = []
  const unit = (u: UnitJoin, kind: VehicleKind, at: string): VehicleTime => ({
    unitId: u.id, kind, at, bookingId: u.bookings.id, bookingCode: u.bookings.booking_code, customerName: u.bookings.customer_name,
    customerId: u.bookings.customer_id, seq: u.seq, unitTotal: u.bookings.unit_count, containerNo: u.container_no, truckPlate: u.truck_plate,
  })
  for (const u of (p.data ?? []) as unknown as UnitJoin[]) {
    const at = u.packed_at ?? u.pickup_at
    if (u.status !== 'Cancelled' && at) out.push(unit(u, 'pickup', at))
  }
  for (const u of (d.data ?? []) as unknown as UnitJoin[]) {
    const at = u.delivered_at ?? u.delivery_at
    if (u.status !== 'Cancelled' && at) out.push(unit(u, 'delivery', at))
  }
  type BJoin = { id: string; booking_code: string; customer_name: string; customer_id: string | null; transport_at: string; booking_units: { id: string }[] }
  for (const x of (b.data ?? []) as unknown as BJoin[]) {
    if (x.booking_units?.length) continue
    out.push({ unitId: null, kind: 'transport', at: x.transport_at, bookingId: x.id, bookingCode: x.booking_code, customerName: x.customer_name,
      customerId: x.customer_id, seq: null, unitTotal: 0, containerNo: null, truckPlate: null })
  }
  return out
}
