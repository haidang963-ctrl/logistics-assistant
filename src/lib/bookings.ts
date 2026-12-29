import { autoBookingStatus } from './status'
import { supabase } from './supabase'
import type { AuditLogRow, BookingRow, BookingStatus, BookingUnitRow, Json, TransportType } from './database.types'
import { CLOSED_STATUSES } from './labels'
import { vnDayStart, addDays } from './time'
import { isOffline } from './offlineData'
import type { MasterKind } from './master'
import { anchoredBookingIds } from './brotex'

export type Booking = BookingRow
export type BookingUnit = BookingUnitRow

export interface BookingFilter {
  /** đúng một tuyến, dạng routeParam: "từ|đến" */
  route?: string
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

const likeExact = (s: string) => s.replace(/[\\%_]/g, '\\$&')
type RouteOf = Pick<Booking, 'pickup_location' | 'delivery_location'>
export const routeParam = (b: RouteOf) => (b.pickup_location || b.delivery_location ? `${b.pickup_location ?? ''}|${b.delivery_location ?? ''}` : '')
/** Các tuyến đã dùng (1.000 shipment mới nhất), xếp A → Z, cho nút Khách · Tuyến */
export async function loadRoutes(orgId: string): Promise<{ key: string; label: string }[]> {
  const { data, error } = await supabase.from('bookings').select('pickup_location, delivery_location').eq('org_id', orgId).order('created_at', { ascending: false }).limit(1000)
  if (error) throw error
  const m = new Map<string, { key: string; label: string }>()
  for (const b of data ?? []) { const k = routeParam(b); if (k && !m.has(k.toLowerCase())) m.set(k.toLowerCase(), { key: k, label: route(b) }) }
  return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi', { numeric: true }))
}

/** List row: the booking plus the status of each of its units (for the unit progress summary) */
export type BookingListRow = Booking & { booking_units: { seq?: number; status: BookingStatus; pickup_at?: string | null; delivery_at?: string | null;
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

/** Mã cũ trên giấy tờ / Excel đã in: gõ BK-2612-0008 vẫn ra HD2612-008 (migration 0023) */
export const oldCodeToHd = (s: string) => s.replace(/\bBK-?(\d{4})-0?(\d{3,})\b/i, 'HD$1-$2')

const NO_FILTER: BookingFilter = {}
/** Mất mạng: lọc trên máy từ danh sách đầy đủ đã tải sẵn (200 shipment mới nhất) */
async function listOffline(orgId: string, f: BookingFilter): Promise<BookingListRow[]> {
  const low = (v: string | null | undefined) => (v ?? '').toLowerCase()
  const { rows } = await fetchBookings(orgId, NO_FILTER, 0)
  const s = low(f.search ? oldCodeToHd(escapeLike(f.search)) : '')
  const hits = new Set(s ? (await loadUnitWords(orgId)).filter((u) => [u.container_no, u.truck_plate, u.trailer_plate, u.driver_name, u.seal_no].some((v) => low(v).includes(s))).map((u) => u.booking_id) : [])
  const trips = new Set(f.supplier ? (await loadTripSuppliers(orgId)).filter((t) => t.supplier_name === f.supplier).map((t) => t.booking_id) : [])
  const anchored = new Set(f.anchor ? await anchoredBookingIds(orgId) : [])
  const from = f.from ? vnDayStart(f.from) : '', to = f.to ? vnDayStart(addDays(f.to, 1)) : ''
  return rows.filter((b) => {
    const at = b.transport_at ? new Date(b.transport_at).toISOString() : ''
    return (!s || hits.has(b.id) || [b.booking_code, b.customer_name, b.supplier_name, b.pickup_location, b.delivery_location].some((v) => low(v).includes(s)))
      && (!f.status || (f.status === 'open' ? !(CLOSED_STATUSES as readonly string[]).includes(b.status) : b.status === f.status))
      && (!f.transportType || b.transport_type === f.transportType) && (!f.customer || b.customer_name === f.customer)
      && (!f.route || low(routeParam(b)) === low(f.route))
      && (!f.vehicleType || b.vehicle_type === f.vehicleType || b.booking_units.some((u) => u.vehicle_type === f.vehicleType))
      && (!f.supplier || b.supplier_name === f.supplier || trips.has(b.id))
      && (!f.anchor || anchored.has(b.id) === (f.anchor === 'yes'))
      && (!from || at >= from) && (!to || (!!at && at < to))
  })
}
/** Số cont, biển số, tài xế của mọi xe: để ô tìm kiếm chạy khi mất mạng */
export async function loadUnitWords(orgId: string) {
  const { data, error } = await supabase.from('booking_units').select('booking_id, container_no, truck_plate, trailer_plate, driver_name, seal_no').eq('org_id', orgId).order('created_at', { ascending: false }).limit(1000)
  if (error) throw error
  return data ?? []
}
export async function loadTripSuppliers(orgId: string) {
  const { data, error } = await supabase.from('unit_trips').select('booking_id, supplier_name').eq('org_id', orgId).eq('state', 'active').limit(1000)
  if (error) throw error
  return data ?? []
}

/** Dấu sao (0026). Không đổi version nên không đụng người đang sửa shipment đó */
export async function setStar(id: string, starred: boolean) {
  if (isOffline()) throw new Error('Đang mất mạng, chưa lưu được dấu sao.')
  const { data, error } = await supabase.from('bookings').update({ starred }).eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Không lưu được dấu sao: shipment đã bị xoá hoặc bạn không có quyền sửa.')
}

export async function listBookings(orgId: string, f: BookingFilter, page = 0): Promise<{ rows: BookingListRow[]; more: boolean }> {
  if (!isOffline()) return fetchBookings(orgId, f, page)
  return { rows: page ? [] : await listOffline(orgId, f), more: false }
}
async function fetchBookings(orgId: string, f: BookingFilter, page = 0): Promise<{ rows: BookingListRow[]; more: boolean }> {
  let q = supabase.from('bookings').select('*, booking_units(seq, status, pickup_at, delivery_at, packed_at, delivered_at, vehicle_type)').eq('org_id', orgId)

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
    const hd = oldCodeToHd(s)
    if (hd !== s) ors.push(`booking_code.ilike.%${hd}%`)
    if (ids.length) ors.push(`id.in.(${ids.join(',')})`)
    q = q.or(ors.join(','))
  }
  if (f.status === 'open') q = q.not('status', 'in', `(${CLOSED_STATUSES.map((x) => `"${x}"`).join(',')})`)
  else if (f.status) q = q.eq('status', f.status)
  if (f.transportType) q = q.eq('transport_type', f.transportType)
  if (f.customer) q = q.eq('customer_name', f.customer)
  if (f.route) {
    // không phân biệt hoa thường, còn lại phải đúng nguyên tên
    const [from, to] = f.route.split('|')
    q = from ? q.ilike('pickup_location', likeExact(from)) : q.is('pickup_location', null)
    q = to ? q.ilike('delivery_location', likeExact(to)) : q.is('delivery_location', null)
  }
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
  /** Màn hình booking laptop (migration 0021); undefined = form không có ô này, giữ nguyên */
  need_co?: boolean
  need_quarantine?: boolean
  cutoff_at?: string | null
  empty_return_at?: string | null
  order_expiry_at?: string | null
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
  /** Loại hình gõ tay khi transport_type = 'Other' (migration 0021) */
  transport_type_other?: string
}

const str = (v: string | null | undefined) => v ?? ''
/** Booking đang lưu -> bản nháp để sửa rồi lưu lại bằng saveBooking */
export const bookingDraftOf = (x: Booking): BookingDraft => ({
  id: x.id, version: x.version, booking_date: x.booking_date, transport_type: x.transport_type,
  customer_name: x.customer_name, pickup_location: str(x.pickup_location), delivery_location: str(x.delivery_location),
  transport_at: x.transport_at, vehicle_type: str(x.vehicle_type), unit_count: x.unit_count,
  supplier_name: str(x.supplier_name), status: x.status, special_instructions: str(x.special_instructions),
  internal_notes: str(x.internal_notes), cutoff_at: x.cutoff_at ?? null, empty_return_at: x.empty_return_at ?? null,
  order_expiry_at: x.order_expiry_at ?? null, packing_area: str(x.packing_area), transport_type_other: str(x.transport_type_other),
})
export const unitDraftOf = (u: BookingUnit): UnitDraft => ({
  id: u.id, version: u.version, vehicle_type: str(u.vehicle_type), driver_name: str(u.driver_name), driver_phone: str(u.driver_phone),
  truck_plate: str(u.truck_plate), trailer_plate: str(u.trailer_plate), container_no: str(u.container_no), seal_no: str(u.seal_no),
  pickup_at: u.pickup_at, delivery_at: u.delivery_at, status: u.status, notes: str(u.notes), packing_area: str(u.packing_area),
  inspection: u.inspection ?? false,
})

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
    p_booking: (({ packing_area: _a, transport_type_other: _o, ...x }) => x)(booking) as unknown as Json,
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
  if (error) throw /bookings_transport_type_check/.test(error.message ?? '') ? new Error(NEED_0021) : error
  await saveBookingPackingArea(data as unknown as Booking, booking.packing_area)
  await saveTypeOther(data as unknown as Booking, booking)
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
      ? 'Shipment đã lưu, nhưng chưa lưu được Khu vực đóng hàng: cơ sở dữ liệu chưa cập nhật (migration 0009).'
      : `Shipment đã lưu, nhưng chưa lưu được Khu vực đóng hàng: ${error.message}`)
  }
}

export const NEED_0021 = 'Phần này cần cập nhật cơ sở dữ liệu trước (migration 0021).'
/** Loại hình "Khác": chữ gõ tay (0021), ghi ngay sau save_booking */
async function saveTypeOther(b: Booking, d: BookingDraft) {
  const v = (d.transport_type === 'Other' && d.transport_type_other?.trim()) || null
  if ((b.transport_type_other ?? null) === v) return
  const { error } = await supabase.from('bookings').update({ transport_type_other: v }).eq('id', b.id).select('id')
  if (error) throw new Error(`Shipment đã lưu, nhưng chưa lưu được tên loại hình: ${error.code === 'PGRST204' ? NEED_0021 : error.message}`)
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
    if ('need_co' in r) {
      if (u.need_co !== undefined && r.need_co !== u.need_co) patch.need_co = u.need_co
      if (u.need_quarantine !== undefined && r.need_quarantine !== u.need_quarantine) patch.need_quarantine = u.need_quarantine
      for (const k of ['cutoff_at', 'empty_return_at', 'order_expiry_at'] as const)
        if (u[k] !== undefined && !sameTime(r[k], u[k])) patch[k] = u[k]
    }
    if (!Object.keys(patch).length) continue
    const up = await supabase.from('booking_units').update(patch).eq('id', r.id).select('id')
    if (up.error) throw new Error(`Shipment đã lưu, nhưng chưa lưu được Khu vực đóng hàng / Kiểm hoá / mốc ngày của xe ${i + 1}: ${up.error.message}`)
  }
}

export const sameTime = (a: string | null | undefined, b: string | null | undefined) =>
  a && b ? Date.parse(a) === Date.parse(b) : !a && !b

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
  if (!data?.length) throw new Error('Shipment vừa được người khác cập nhật. Hãy tải lại trang.')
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
  if (!data?.length) throw new Error('Shipment vừa được người khác cập nhật. Hãy tải lại trang.')
  return data[0]
}

/**
 * Dang 25/12 (duyệt "chặn ở app"): xoá hẳn một shipment ĐÃ HUỶ. Chỉ chủ / quản trị thấy nút (app chặn, database vẫn theo quyền sửa).
 * Xe / cont, phí cảng, giá mua đi theo (database tự xoá kèm). Shipment đã có lịch sử điều xe thì không xoá (lịch sử điều xe không bao giờ xoá).
 * Database không cho xoá nhắc việc, nên nhắc việc của shipment chuyển sang Đã huỷ và bỏ liên kết với shipment / xe trước khi xoá.
 */
export async function deleteCancelledBooking(b: Pick<Booking, 'id' | 'booking_code'>): Promise<void> {
  const { data: cur, error: e0 } = await supabase.from('bookings').select('id, status, version').eq('id', b.id).maybeSingle()
  if (e0) throw e0
  if (!cur) throw new Error('Shipment này đã được xoá.')
  if (cur.status !== 'Cancelled') throw new Error('Chỉ xoá được shipment đã Hủy chuyến. Hãy tải lại trang.')
  const { count, error: e1 } = await supabase.from('unit_trips').select('id', { count: 'exact', head: true }).eq('booking_id', b.id)
  if (e1) throw e1
  if (count) throw new Error(`Shipment ${b.booking_code} đã có lịch sử điều xe nên không xoá được. Shipment vẫn nằm ở nhóm Hủy chuyến.`)
  const { error: e2 } = await supabase.from('reminders').update({ status: 'cancelled', cancel_reason: `Shipment ${b.booking_code} đã xoá` })
    .eq('booking_id', b.id).eq('status', 'open')
  if (e2) throw e2
  const { error: e3 } = await supabase.from('reminders').update({ booking_id: null, unit_id: null }).eq('booking_id', b.id)
  if (e3) throw e3
  const { data, error } = await supabase.from('bookings').delete().eq('id', b.id).eq('version', cur.version).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Shipment vừa được người khác cập nhật hoặc tài khoản không có quyền xoá. Hãy tải lại trang.')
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

/** Sửa vài ô của booking, có khoá phiên bản */
export async function updateBooking(b: Booking, patch: Partial<Booking>): Promise<Booking> {
  const { data, error } = await supabase.from('bookings').update(patch).eq('id', b.id).eq('version', b.version).select()
  if (error) throw error
  if (!data?.length) throw new Error('Shipment vừa được người khác cập nhật. Hãy tải lại trang.')
  return data[0]
}
