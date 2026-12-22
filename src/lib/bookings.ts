import { autoBookingStatus } from './status'
import { supabase } from './supabase'
import type { AuditLogRow, BookingRow, BookingStatus, BookingUnitRow, Json, TransportType } from './database.types'
import { CLOSED_STATUSES } from './labels'
import { vnDayStart, addDays } from './time'
import type { MasterKind } from './master'
import { anchoredBookingIds } from './brotex'

export type Booking = BookingRow
export type BookingUnit = BookingUnitRow

export interface BookingFilter {
  search?: string
  status?: BookingStatus | 'open' | ''
  transportType?: TransportType | ''
  from?: string // Vietnam date, transport date
  to?: string
  /** Exact customer name (from the customer list) */
  customer?: string
  /** Vehicle / container type: on the booking or on any of its vehicles */
  vehicleType?: string
  /** Transport supplier: on the booking or (Brotex) on any active packing / delivery trip */
  supplier?: string
  /** Brotex anchor: 'yes' = a container anchored ≥ 1 day, 'no' = none */
  anchor?: 'yes' | 'no' | ''
}

/** PostgREST quoted value inside or=(…) / in.(…) */
const pq = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

export const PAGE_SIZE = 200

function escapeLike(s: string) {
  return s.replace(/[%_,()\\]/g, ' ').trim()
}

/** List row: the booking plus the status of each of its units (for the unit progress summary) */
export type BookingListRow = Booking & { booking_units: { status: BookingStatus; pickup_at?: string | null; delivery_at?: string | null;
  packed_at?: string | null; delivered_at?: string | null; vehicle_type?: string | null }[] }

type DatedUnit = { status: BookingStatus | string; pickup_at?: string | null; delivery_at?: string | null; packed_at?: string | null; delivered_at?: string | null }
/** Dang 22/12: giờ của mỗi xe = giờ thực tế (đã đóng / đã giao) nếu có, chưa có thì giờ kế hoạch (dự kiến), giống thẻ cont */
const unitTime = (u: DatedUnit, k: 'pack' | 'deliver') => k === 'pack' ? (u.packed_at ?? u.pickup_at) : (u.delivered_at ?? u.delivery_at)
const earliest = (units: DatedUnit[], k: 'pack' | 'deliver') =>
  units.filter((u) => u.status !== 'Cancelled' && unitTime(u, k)).map((u) => unitTime(u, k) as string).sort()[0] ?? null
/** Ngày đóng (Pickup) của booking = sớm nhất của các xe chưa huỷ (giờ thực tế nếu đã đóng, không thì kế hoạch);
 *  xe chưa có ngày thì lấy ngày của booking. */
export function bookingPackAt(b: Pick<Booking, 'transport_at'>, units: DatedUnit[]): string | null {
  return earliest(units, 'pack') ?? b.transport_at ?? null
}
/** Ngày giao chung của booking = sớm nhất của các xe chưa huỷ (giờ thực tế nếu đã giao, không thì kế hoạch) */
export function bookingDeliverAt(units: DatedUnit[]): string | null {
  return earliest(units, 'deliver')
}

export async function listBookings(orgId: string, f: BookingFilter, page = 0): Promise<{ rows: BookingListRow[]; more: boolean }> {
  let q = supabase.from('bookings').select('*, booking_units(status, pickup_at, delivery_at, packed_at, delivered_at, vehicle_type)').eq('org_id', orgId)

  const s = f.search ? escapeLike(f.search) : ''
  if (s) {
    // Also match container numbers / plates / drivers on the booking's units
    const { data: unitHits, error } = await supabase
      .from('booking_units')
      .select('booking_id')
      .eq('org_id', orgId)
      .or(['container_no', 'truck_plate', 'trailer_plate', 'driver_name', 'seal_no'].map((c) => `${c}.ilike.%${s}%`).join(','))
      .limit(500)
    if (error) throw error
    const ids = [...new Set((unitHits ?? []).map((u) => u.booking_id))]
    const ors = ['booking_code', 'customer_name', 'supplier_name', 'pickup_location', 'delivery_location']
      .map((c) => `${c}.ilike.%${s}%`)
    if (ids.length) ors.push(`id.in.(${ids.join(',')})`)
    q = q.or(ors.join(','))
  }
  if (f.status === 'open') q = q.not('status', 'in', `(${CLOSED_STATUSES.map((x) => `"${x}"`).join(',')})`)
  else if (f.status) q = q.eq('status', f.status)
  if (f.transportType) q = q.eq('transport_type', f.transportType)
  if (f.customer) q = q.eq('customer_name', f.customer)
  if (f.vehicleType) {
    // Bookings of that type, plus bookings where only some vehicles have that type
    const { data, error } = await supabase.from('booking_units').select('booking_id, bookings!inner(vehicle_type)')
      .eq('org_id', orgId).eq('vehicle_type', f.vehicleType)
      .or(`vehicle_type.neq.${pq(f.vehicleType)},vehicle_type.is.null`, { referencedTable: 'bookings' }).limit(500)
    if (error) throw error
    q = q.or(orIds(`vehicle_type.eq.${pq(f.vehicleType)}`, (data ?? []).map((r) => r.booking_id)))
  }
  if (f.supplier) {
    // Booking supplier, plus (Brotex) the supplier of any current packing / delivery trip
    const { data, error } = await supabase.from('unit_trips').select('booking_id, bookings!inner(supplier_name)')
      .eq('org_id', orgId).eq('state', 'active').eq('supplier_name', f.supplier)
      .or(`supplier_name.neq.${pq(f.supplier)},supplier_name.is.null`, { referencedTable: 'bookings' }).limit(500)
    if (error && !/unit_trips/.test(error.message ?? '')) throw error // before migration 0005: booking supplier only
    q = q.or(orIds(`supplier_name.eq.${pq(f.supplier)}`, (data ?? []).map((r) => r.booking_id)))
  }
  if (f.anchor) {
    const ids = await anchoredBookingIds(orgId)
    if (f.anchor === 'yes') {
      if (!ids.length) return { rows: [], more: false }
      q = q.in('id', ids)
    } else if (ids.length) q = q.not('id', 'in', `(${ids.join(',')})`)
  }
  if (f.from) q = q.gte('transport_at', vnDayStart(f.from))
  if (f.to) q = q.lt('transport_at', vnDayStart(addDays(f.to, 1)))

  const { data, error } = await q
    // Newest booking first (Dang 20/12): creation order, not packing date
    .order('created_at', { ascending: false })
    .order('booking_code', { ascending: false })
    .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE) // one extra row tells us if there is more
  if (error) throw error
  const rows = (data ?? []) as unknown as BookingListRow[]
  return { rows: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE }
}

export type BookingGroupKey = 'run' | 'done' | 'cancel'
/** Dang 22/12: danh sách Booking chia nhóm Đang chạy (trên) → Đã giao → Hủy chuyến (dưới cùng). Giữ thứ tự trong từng nhóm; bỏ nhóm trống. */
export function groupBookings<T extends { status: string }>(rows: T[]): { key: BookingGroupKey; label: string; rows: T[] }[] {
  const key = (s: string): BookingGroupKey => (s === 'Cancelled' ? 'cancel' : s === 'Delivered' || s === 'Completed' ? 'done' : 'run')
  const groups = [
    { key: 'run' as const, label: 'Đang chạy', rows: [] as T[] },
    { key: 'done' as const, label: 'Đã giao', rows: [] as T[] },
    { key: 'cancel' as const, label: 'Hủy chuyến', rows: [] as T[] },
  ]
  for (const r of rows) groups.find((g) => g.key === key(r.status))!.rows.push(r)
  return groups.filter((g) => g.rows.length)
}

function orIds(first: string, ids: string[]): string {
  const u = [...new Set(ids)]
  return u.length ? `${first},id.in.(${u.join(',')})` : first
}

export async function getBooking(id: string): Promise<{ booking: Booking; units: BookingUnit[] }> {
  const [b, u] = await Promise.all([
    supabase.from('bookings').select('*').eq('id', id).single(),
    supabase.from('booking_units').select('*').eq('booking_id', id).order('seq'),
  ])
  if (b.error) throw b.error
  if (u.error) throw u.error
  return { booking: b.data, units: u.data ?? [] }
}

export interface UnitDraft {
  id?: string
  version?: number
  vehicle_type: string
  driver_name: string
  driver_phone: string
  truck_plate: string
  trailer_plate: string
  container_no: string
  seal_no: string
  pickup_at: string | null
  delivery_at: string | null
  status: BookingStatus
  notes: string
  /** Gói 1 (migration 0006): saved right after save_booking, matched by position (= seq) */
  packing_area: string
  inspection: boolean
}

export interface BookingDraft {
  id?: string
  version?: number
  booking_date: string
  transport_type: TransportType
  customer_name: string
  pickup_location: string
  delivery_location: string
  transport_at: string | null
  vehicle_type: string
  unit_count: number
  supplier_name: string
  status: BookingStatus
  special_instructions: string
  internal_notes: string
  /** Gói 2A: dates that create reminders automatically (migration 0007) */
  cutoff_at: string | null
  empty_return_at: string | null
  order_expiry_at: string | null
  /** Khu vực đóng hàng of the booking (migration 0009), saved right after save_booking */
  packing_area: string
}

export const DEADLINE_FIELDS = [
  { key: 'cutoff_at', label: 'Giao hàng trước cut-off' },
  { key: 'empty_return_at', label: 'Hạn trả rỗng' },
  { key: 'order_expiry_at', label: 'Hết hạn lệnh / miễn phí neo' },
] as const

/** Saves booking + units in one database transaction. Resolves only after the server confirms. */
export async function saveBooking(
  orgId: string,
  booking: BookingDraft,
  units: UnitDraft[],
  newMaster: { kind: MasterKind; name: string }[],
): Promise<Booking> {
  const args = {
    p_org: orgId,
    p_booking: (({ packing_area: _a, ...x }) => x)(booking) as unknown as Json,
    p_units: units.map(({ packing_area: _p, inspection: _i, ...u }) => u) as unknown as Json,
    p_new_master: newMaster as unknown as Json,
  }
  // save_booking_v2 (0007) also saves the 3 dates in the same transaction
  const { data, error } = await supabase.rpc('save_booking_v2', args)
  if (error && (error.code === 'PGRST202' || /save_booking_v2/.test(error.message ?? ''))) {
    // Database without migration 0007 yet: save as before, the dates cannot be stored
    if (booking.cutoff_at || booking.empty_return_at || booking.order_expiry_at)
      throw new Error('Chưa lưu được mốc ngày cut-off / trả rỗng / hết hạn lệnh: cơ sở dữ liệu chưa cập nhật (migration 0007). Hãy xoá các ngày này hoặc liên hệ quản trị.')
    const old = await supabase.rpc('save_booking', args)
    if (old.error) throw old.error
    await saveBookingPackingArea(old.data as unknown as Booking, booking.packing_area)
    await saveUnitExtras(old.data as unknown as Booking, units)
    return old.data as unknown as Booking
  }
  if (error) throw error
  await saveBookingPackingArea(data as unknown as Booking, booking.packing_area)
  await saveUnitExtras(data as unknown as Booking, units)
  return data as unknown as Booking
}

/** Booking-level Khu vực đóng hàng (0009): save_booking does not know the column, so it is written right after. */
async function saveBookingPackingArea(b: Booking, value: string) {
  const area = value.trim() || null
  if ((b.packing_area ?? null) === area) return
  const { error } = await supabase.from('bookings').update({ packing_area: area }).eq('id', b.id).select('id')
  if (error) {
    const missing = error.code === 'PGRST204' || /packing_area/.test(error.message ?? '')
    throw new Error(missing
      ? 'Booking đã lưu, nhưng chưa lưu được Khu vực đóng hàng: cơ sở dữ liệu chưa cập nhật (migration 0009).'
      : `Booking đã lưu, nhưng chưa lưu được Khu vực đóng hàng: ${error.message}`)
  }
}

/** Khu vực đóng hàng + Kiểm hoá per xe/cont: save_booking does not know these columns, so they are written
 *  right after it (units are stored in form order, seq 1..n). Only changed values are sent. */
async function saveUnitExtras(b: Booking, units: UnitDraft[]) {
  const { data, error } = await supabase.from('booking_units').select('*').eq('booking_id', b.id).order('seq')
  if (error) throw error
  const rows = (data ?? []) as (BookingUnit & { packing_area?: string | null; inspection?: boolean | null })[]
  for (let i = 0; i < Math.min(rows.length, units.length); i++) {
    const r = rows[i], u = units[i]
    const patch: Partial<BookingUnit> = {}
    const area = u.packing_area.trim() || null
    if ((r.packing_area ?? null) !== area) patch.packing_area = area
    if ((r.inspection ?? false) !== u.inspection) patch.inspection = u.inspection
    if (!Object.keys(patch).length) continue
    const up = await supabase.from('booking_units').update(patch).eq('id', r.id).select('id')
    if (up.error) throw new Error(`Booking đã lưu, nhưng chưa lưu được Khu vực đóng hàng / Kiểm hoá của xe ${i + 1}: ${up.error.message}`)
  }
}

/** "2 × 40HC" hoặc khi trộn loại xe (Dang 21/12): "1 × 40HC + 1 × Tải 5T" — theo các xe chưa huỷ */
export function vehicleMix(b: Pick<Booking, 'unit_count' | 'vehicle_type'>, units: { status: BookingStatus; vehicle_type?: string | null }[]): string {
  const live = units.filter((u) => u.status !== 'Cancelled')
  if (!live.length) return `${b.unit_count} × ${b.vehicle_type || 'xe'}`
  const n = new Map<string, number>()
  for (const u of live) { const k = (u.vehicle_type || b.vehicle_type || 'xe').trim(); n.set(k, (n.get(k) ?? 0) + 1) }
  return [...n].map(([k, c]) => `${c} × ${k}`).join(' + ')
}

/** Ghi chú booking (Yêu cầu đặc biệt) sửa tại chỗ, có khoá phiên bản */
export async function setBookingNote(b: Booking, note: string): Promise<Booking> {
  const { data, error } = await supabase.from('bookings').update({ special_instructions: note.trim() || null })
    .eq('id', b.id).eq('version', b.version).select()
  if (error) throw error
  if (!data?.length) throw new Error('Booking vừa được người khác cập nhật. Hãy tải lại trang.')
  return data[0]
}

/** Dang 21/12: booking tự chạy theo xe — đổi trạng thái khi các xe đã giao hết / huỷ hết (hoặc có xe quay lại chưa giao) */
export async function syncBookingStatus(b: Booking, units: { status: string }[]): Promise<Booking> {
  const t = autoBookingStatus(b.status, units)
  if (!t) return b
  try { return await setBookingStatus(b, t) } catch { return b }
}

/** Quick status change with optimistic locking */
export async function setBookingStatus(b: Booking, status: BookingStatus): Promise<Booking> {
  const { data, error } = await supabase
    .from('bookings')
    .update({ status })
    .eq('id', b.id)
    .eq('version', b.version)
    .select()
  if (error) throw error
  if (!data?.length) throw new Error('Booking vừa được người khác cập nhật. Hãy tải lại trang.')
  return data[0]
}

/** Quick dispatch update of one unit with optimistic locking */
export async function updateUnit(u: BookingUnit, patch: Partial<BookingUnit>): Promise<BookingUnit> {
  const { data, error } = await supabase
    .from('booking_units')
    .update(patch)
    .eq('id', u.id)
    .eq('version', u.version)
    .select()
  if (error) throw error
  if (!data?.length) throw new Error('Xe/container này vừa được người khác cập nhật. Hãy tải lại.')
  return data[0]
}

export async function getHistory(bookingId: string): Promise<{ logs: AuditLogRow[]; users: Map<string, string> }> {
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .eq('booking_id', bookingId)
    .order('changed_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(500)
  if (error) throw error
  const logs = data ?? []
  const ids = [...new Set(logs.map((l) => l.changed_by).filter((x): x is string => !!x))]
  const users = new Map<string, string>()
  if (ids.length) {
    const { data: ps } = await supabase.from('profiles').select('id, full_name, email').in('id', ids)
    for (const p of ps ?? []) users.set(p.id, p.full_name || p.email || '')
  }
  return { logs, users }
}

export function route(b: Pick<Booking, 'pickup_location' | 'delivery_location'>): string {
  return [b.pickup_location, b.delivery_location].filter(Boolean).join(' → ')
}
