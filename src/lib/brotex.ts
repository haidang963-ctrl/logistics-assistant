// Brotex KCN Phước Đông (nội địa bông phế): container stages, dispatch trips, anchor days.
// Design: docs/BROTEX-THIET-KE-DA-DUYET.md. All rules are enforced by the database (migration 0005);
// the app only reads brotex_containers_v (anchor days computed there, never in JavaScript) and calls the RPCs.
import { supabase } from './supabase'
import type { BrotexContainerRow, ContStage, TripPurpose, TripState, UnitTripRow } from './database.types'

export type BrotexContainer = BrotexContainerRow
export type UnitTrip = UnitTripRow

export const STAGES: ContStage[] = ['waiting_pack', 'packed', 'waiting_inspection', 'waiting_co', 'waiting_delivery', 'delivered']
export const STAGE_LABEL: Record<ContStage, string> = {
  waiting_pack: 'Chờ đóng hàng',
  packed: 'Đã đóng hàng',
  waiting_inspection: 'Chờ kiểm hoá',
  waiting_co: 'Đang neo chờ CO',
  waiting_delivery: 'Đang giao hàng',
  delivered: 'Đã giao hàng',
}
/** Nhập khẩu (Dang 21/12): Chờ lấy hàng → (Chờ kiểm hoá, nếu tick) → Đang giao hàng → Đã giao hàng.
 *  Giờ lấy hàng lưu ở packed_at (cùng cột với giờ đóng hàng), nên không đổi database. */
export function stagesFor(importing: boolean, insp: boolean, current?: ContStage): ContStage[] {
  if (!importing) return STAGES
  const list: ContStage[] = insp ? ['waiting_pack', 'waiting_inspection', 'waiting_delivery', 'delivered'] : ['waiting_pack', 'waiting_delivery', 'delivered']
  // xe cũ lỡ ở giai đoạn không dùng cho nhập khẩu: vẫn hiện để không mất chọn
  return current && !list.includes(current) ? STAGES.filter((x) => list.includes(x) || x === current) : list
}
export function stageLabel(s: ContStage, importing = false): string {
  return importing && s === 'waiting_pack' ? 'Chờ lấy hàng' : STAGE_LABEL[s]
}
export const packWord = (importing = false) => (importing ? 'pickup' : 'đóng hàng')
export const PURPOSE_LABEL: Record<TripPurpose, string> = { pack: 'Đóng hàng', deliver: 'Giao hàng' }
export const TRIP_STATE_LABEL: Record<TripState, string> = { active: 'Đang thực hiện', replaced: 'Đã thay', cancelled: 'Đã huỷ' }

/** "Neo: 2 ngày" / "Neo: 1 ngày (tạm tính)" / "" (not packed yet). The number comes from the database. */
export function anchorText(c: Pick<BrotexContainer, 'anchor_days' | 'anchor_provisional'>): string {
  if (c.anchor_days == null) return ''
  return `${c.anchor_days} ngày${c.anchor_provisional ? ' (tạm tính)' : ''}`
}

/** Before migration 0005 the view / table do not exist yet: treat as "no Brotex" instead of breaking the page. */
function notMigrated(e: { code?: string; message?: string } | null): boolean {
  return !!e && (e.code === 'PGRST205' || e.code === '42P01' || e.code === 'PGRST200' || e.code === '42703'
    || /brotex_containers_v|unit_trips|column .*flow/i.test(e.message ?? ''))
}

/** Containers + trips of one booking. Empty when the booking is not a Brotex booking. */
export async function loadBookingBrotex(bookingId: string): Promise<{ containers: BrotexContainer[]; trips: UnitTrip[] }> {
  const c = await supabase.from('brotex_containers_v').select('*').eq('booking_id', bookingId).order('seq')
  if (c.error) {
    if (notMigrated(c.error)) return { containers: [], trips: [] }
    throw c.error
  }
  if (!c.data?.length) return { containers: [], trips: [] }
  const t = await supabase.from('unit_trips').select('*').eq('booking_id', bookingId).order('trip_no', { ascending: false })
  if (t.error) throw t.error
  return { containers: c.data, trips: t.data ?? [] }
}

/** Does this organization have a Brotex customer? (shows the list filter and the Excel button) */
export async function orgHasBrotex(orgId: string): Promise<boolean> {
  const { data, error } = await supabase.from('customers').select('id').eq('org_id', orgId).eq('flow', 'brotex_cotton').limit(1)
  if (error) {
    if (notMigrated(error)) return false
    throw error
  }
  return (data?.length ?? 0) > 0
}

/** Per booking: largest anchor days among its containers (and whether that number is still provisional). */
export interface BookingAnchor { days: number | null; provisional: boolean; containers: number }

export async function loadAnchors(orgId: string, bookingIds: string[]): Promise<Map<string, BookingAnchor>> {
  const out = new Map<string, BookingAnchor>()
  if (!bookingIds.length) return out
  const { data, error } = await supabase.from('brotex_containers_v')
    .select('booking_id, anchor_days, anchor_provisional').eq('org_id', orgId).in('booking_id', bookingIds)
  if (error) {
    if (notMigrated(error)) return out
    throw error
  }
  for (const r of data ?? []) {
    const cur = out.get(r.booking_id) ?? { days: null, provisional: false, containers: 0 }
    cur.containers++
    if (r.anchor_days != null && (cur.days == null || r.anchor_days > cur.days
        || (r.anchor_days === cur.days && r.anchor_provisional))) {
      cur.days = r.anchor_days
      cur.provisional = r.anchor_provisional
    }
    out.set(r.booking_id, cur)
  }
  return out
}

/** Booking ids having at least one container anchored ≥ 1 day (list filter "Neo"). Days come from the database. */
export async function anchoredBookingIds(orgId: string): Promise<string[]> {
  const { data, error } = await supabase.from('brotex_containers_v').select('booking_id')
    .eq('org_id', orgId).gte('anchor_days', 1).limit(5000)
  if (error) {
    if (notMigrated(error)) return []
    throw error
  }
  return [...new Set((data ?? []).map((r) => r.booking_id))]
}

/** Since 0016: every vehicle / container (normal ones too). Optional stages (Chờ kiểm hoá, Neo chờ CO) can be skipped. */
export async function setStage(c: Pick<BrotexContainer, 'unit_id' | 'version'>, stage: ContStage,
  packedAt: string | null, deliveredAt: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_unit_stage', {
    p_unit: c.unit_id, p_version: c.version, p_stage: stage, p_packed_at: packedAt, p_delivered_at: deliveredAt,
  })
  if (error) throw error
}

export interface TripDraft {
  purpose: TripPurpose
  trip_at: string | null
  supplier_name: string
  driver_name: string
  driver_phone: string
  truck_plate: string
  notes: string
}

const blank = (s: string) => s.trim() || null

export async function addTrip(unitId: string, d: TripDraft): Promise<void> {
  if (!d.trip_at) throw new Error('Cần nhập ngày giờ điều xe.')
  const { error } = await supabase.rpc('add_trip', {
    p_unit: unitId, p_purpose: d.purpose, p_trip_at: d.trip_at, p_supplier_name: blank(d.supplier_name),
    p_driver_name: blank(d.driver_name), p_driver_phone: blank(d.driver_phone), p_truck_plate: blank(d.truck_plate),
    p_notes: blank(d.notes),
  })
  if (error) throw error
}

/** "Đổi tài xế/xe": one database transaction (old row → Đã thay, new row → Đang thực hiện). */
export async function replaceTrip(t: Pick<UnitTrip, 'id' | 'version'>, d: TripDraft): Promise<void> {
  const { error } = await supabase.rpc('replace_trip', {
    p_trip: t.id, p_version: t.version, p_supplier_name: blank(d.supplier_name), p_driver_name: blank(d.driver_name),
    p_driver_phone: blank(d.driver_phone), p_truck_plate: blank(d.truck_plate), p_trip_at: d.trip_at, p_notes: blank(d.notes),
  })
  if (error) throw error
}

export async function cancelTrip(t: Pick<UnitTrip, 'id' | 'version'>, reason: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_trip', { p_trip: t.id, p_version: t.version, p_reason: blank(reason) })
  if (error) throw error
}

/** For the booking Excel file: Brotex containers of these bookings + their current (active) trips. */
export async function loadBrotexForBookings(bookingIds: string[]): Promise<{ containers: BrotexContainer[]; trips: UnitTrip[] }> {
  const containers: BrotexContainer[] = []
  const trips: UnitTrip[] = []
  for (let i = 0; i < bookingIds.length; i += 100) { // keep request URLs short
    const ids = bookingIds.slice(i, i + 100)
    const c = await supabase.from('brotex_containers_v').select('*').in('booking_id', ids).limit(5000)
    if (c.error) {
      if (notMigrated(c.error)) return { containers: [], trips: [] }
      throw c.error
    }
    if (!c.data?.length) continue
    containers.push(...c.data)
    const t = await supabase.from('unit_trips').select('*').in('booking_id', ids).eq('state', 'active')
      .order('trip_no').limit(10000)
    if (t.error) throw t.error
    trips.push(...(t.data ?? []))
  }
  return { containers, trips }
}

/** Tổng quan "Cont đang neo": packed, not delivered yet, longest anchor first. Days come from the database. */
export async function loadAnchoredContainers(orgId: string): Promise<BrotexContainer[]> {
  const { data, error } = await supabase.from('brotex_containers_v').select('*').eq('org_id', orgId)
    .eq('anchor_provisional', true).order('anchor_days', { ascending: false }).order('packed_at').limit(200)
  if (error) {
    if (notMigrated(error)) return []
    throw error
  }
  return data ?? []
}
