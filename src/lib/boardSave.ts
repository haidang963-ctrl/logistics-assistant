// Lưu dữ liệu của màn hình booking laptop: đầu booking, từng thẻ xe, xe mới, booking mới.
// Dùng lại đúng các đường lưu sẵn có (save_booking_v2, set_unit_stage, lần điều xe Brotex) nên mọi luật của database vẫn áp dụng.
import { boardStages, stageForTimes } from './board'
import { bookingDraftOf, getBooking, sameTime, saveBooking, unitDraftOf, updateBooking, updateUnit,
  type Booking, type BookingDraft, type BookingUnit, type UnitDraft } from './bookings'
import { addTrip, cancelTrip, loadBookingBrotex, replaceTrip, setStage, type UnitTrip } from './brotex'
import type { ContStage, TransportType, TripPurpose } from './database.types'
import { blankDriver, findDriver, saveDriver, type Driver } from './drivers'
import { inMaster, loadMaster, saveMaster, type MasterLists } from './master'
import { unitStage } from './progress'
import { supabase } from './supabase'
import { vnToday } from './time'

export interface Drv { name: string; phone: string; plate: string; /** không lưu tài xế mới vào danh sách */ skip?: boolean }
export const noDrv = (): Drv => ({ name: '', phone: '', plate: '' })

/** Mọi ô nhập được của một thẻ xe */
export interface UnitVals {
  vehicle_type: string; container_no: string; seal_no: string; notes: string
  /** Tài xế (Brotex: tài xế đóng hàng) */
  driver: Drv
  /** Brotex: tài xế kéo giao */
  del: Drv
  pickup_at: string | null; delivery_at: string | null; packed_at: string | null; delivered_at: string | null
  inspection: boolean
  /** undefined = chưa chọn: Brotex mặc định có, loại khác không */
  need_co?: boolean
  need_quarantine: boolean
  cutoff_at: string | null; empty_return_at: string | null; order_expiry_at: string | null
}
export const blankVals = (like?: Partial<UnitVals>): UnitVals => ({
  vehicle_type: like?.vehicle_type ?? '', container_no: '', seal_no: '', notes: '', driver: noDrv(), del: noDrv(),
  pickup_at: like?.pickup_at ?? null, delivery_at: like?.delivery_at ?? null, packed_at: null, delivered_at: null,
  inspection: false, need_co: like?.need_co, need_quarantine: false,
  cutoff_at: like?.cutoff_at ?? null, empty_return_at: like?.empty_return_at ?? null, order_expiry_at: like?.order_expiry_at ?? null,
})

export const activeTrip = (trips: UnitTrip[], unit: string, p: TripPurpose) => trips
  .filter((t) => t.unit_id === unit && t.purpose === p && t.state === 'active').sort((a, z) => z.trip_no - a.trip_no)[0] as UnitTrip | undefined
const tripDrv = (t?: UnitTrip): Drv => ({ name: t?.driver_name ?? '', phone: t?.driver_phone ?? '', plate: t?.truck_plate ?? '' })

export function valsOf(u: BookingUnit, b: Booking, trips: UnitTrip[]): UnitVals {
  const pack = activeTrip(trips, u.id, 'pack'), del = activeTrip(trips, u.id, 'deliver')
  // Trước migration 0021: mốc ngày chỉ có ở booking
  const own = 'need_co' in u
  return {
    vehicle_type: u.vehicle_type || b.vehicle_type || '', container_no: u.container_no ?? '', seal_no: u.seal_no ?? '', notes: u.notes ?? '',
    // Tài xế trên xe luôn theo lần điều xe mới nhất: có lần giao mà chưa có lần đóng thì tài xế đóng để trống
    driver: pack ? tripDrv(pack) : del ? noDrv() : { name: u.driver_name ?? '', phone: u.driver_phone ?? '', plate: u.truck_plate ?? '' },
    del: tripDrv(del),
    pickup_at: u.pickup_at, delivery_at: u.delivery_at, packed_at: u.packed_at ?? null, delivered_at: u.delivered_at ?? null,
    inspection: u.inspection ?? false, need_co: u.need_co, need_quarantine: u.need_quarantine ?? false,
    cutoff_at: (own ? u.cutoff_at : b.cutoff_at) ?? null, empty_return_at: (own ? u.empty_return_at : b.empty_return_at) ?? null,
    order_expiry_at: (own ? u.order_expiry_at : b.order_expiry_at) ?? null,
  }
}

export interface Head {
  customer_name: string; packing_area: string; pickup_location: string; delivery_location: string
  transport_type: TransportType; transport_type_other: string; supplier_name: string; note: string; booking_date: string; internal_notes: string
}
export const headOf = (b: Booking): Head => ({
  customer_name: b.customer_name, packing_area: b.packing_area ?? '', pickup_location: b.pickup_location ?? '', delivery_location: b.delivery_location ?? '',
  transport_type: b.transport_type, transport_type_other: b.transport_type_other ?? '', supplier_name: b.supplier_name ?? '',
  note: b.special_instructions ?? '', booking_date: b.booking_date, internal_notes: b.internal_notes ?? '',
})
export const blankHead = (): Head => ({ customer_name: '', packing_area: '', pickup_location: '', delivery_location: '', transport_type: 'Domestic',
  transport_type_other: '', supplier_name: '', note: '', booking_date: vnToday(), internal_notes: '' })

/** hints / hintDrivers: chỉ để gợi ý khi gõ (Danh mục + tên đã dùng); lưu thì so với master / drivers thật */
export interface SaveCtx { orgId: string; master: MasterLists; drivers: Driver[]; brotex: boolean; has21: boolean; hints?: MasterLists; hintDrivers?: Driver[] }

const up = (s: string) => s.trim().toUpperCase()
const sameDrv = (a: Drv, b: Drv) => a.name.trim() === b.name.trim() && a.phone.trim() === b.phone.trim() && up(a.plate) === up(b.plate)
const isEmpty = (d: Drv) => !d.name.trim() && !d.phone.trim() && !d.plate.trim()

/** Lỗi nhập của một thẻ xe, null = được lưu */
export function checkUnit(v: UnitVals, brotex: boolean, importing: boolean): string | null {
  const w = importing ? 'pickup' : 'đóng'
  if (v.delivered_at && !v.packed_at) return `Có giờ giao thực tế thì cần giờ ${w} thực tế.`
  if (v.delivered_at && v.packed_at && Date.parse(v.delivered_at) < Date.parse(v.packed_at)) return `Giờ giao thực tế không được trước giờ ${w} thực tế.`
  if (v.pickup_at && v.delivery_at && Date.parse(v.delivery_at) < Date.parse(v.pickup_at)) return `Giờ giao dự kiến không được trước giờ ${w} dự kiến.`
  if (brotex && !isEmpty(v.driver) && !v.driver.name.trim()) return 'Cần nhập tên tài xế đóng hàng.'
  if (brotex && !isEmpty(v.del) && !v.del.name.trim()) return 'Cần nhập tên tài xế kéo giao.'
  if (brotex && v.driver.name.trim() && !v.pickup_at) return 'Có tài xế đóng hàng thì cần ngày giờ đóng dự kiến.'
  if (brotex && v.del.name.trim() && !v.delivery_at) return 'Có tài xế kéo giao thì cần ngày giờ giao dự kiến.'
  return null
}

const newMaster = (c: SaveCtx, h: Head, types: string[]) => [
  ...(!inMaster(c.master.customer, h.customer_name) ? [{ kind: 'customer' as const, name: h.customer_name.trim() }] : []),
  ...[...new Set([h.pickup_location.trim(), h.delivery_location.trim()])].filter((n) => !inMaster(c.master.location, n)).map((n) => ({ kind: 'location' as const, name: n })),
  ...[...new Set(types.map((t) => t.trim()))].filter((n) => !inMaster(c.master.vehicle_type, n)).map((n) => ({ kind: 'vehicle_type' as const, name: n })),
  ...(!inMaster(c.master.supplier, h.supplier_name) ? [{ kind: 'supplier' as const, name: h.supplier_name.trim() }] : []),
]

/** Tài xế gõ mới (có tên + SĐT, chưa có trong danh sách): lưu vào danh sách. Lỗi ở đây không làm hỏng việc lưu xe. */
async function keepDrivers(c: SaveCtx, list: Drv[]) {
  const done = new Set<string>()
  for (const d of list) {
    const k = d.name.trim().toLowerCase()
    if (!k || !d.phone.trim() || d.skip || done.has(k) || findDriver(c.drivers, d.name)) continue
    done.add(k)
    await saveDriver(c.orgId, { ...blankDriver(), name: d.name, phone: d.phone, truck_plate: d.plate }).catch(() => {})
  }
}

function draftOf(v: UnitVals, c: SaveCtx): UnitDraft {
  return {
    vehicle_type: v.vehicle_type.trim(), driver_name: v.driver.name.trim(), driver_phone: v.driver.phone.trim(), truck_plate: up(v.driver.plate), trailer_plate: '',
    container_no: up(v.container_no), seal_no: up(v.seal_no), pickup_at: v.pickup_at, delivery_at: v.delivery_at, status: 'New', notes: v.notes.trim(),
    packing_area: '', inspection: v.inspection,
    ...(c.has21 ? { need_co: v.need_co ?? c.brotex, need_quarantine: v.need_quarantine, cutoff_at: v.cutoff_at, empty_return_at: v.empty_return_at, order_expiry_at: v.order_expiry_at } : {}),
  }
}

const headDraft = (base: BookingDraft, h: Head): BookingDraft => ({
  ...base, customer_name: h.customer_name.trim(), packing_area: h.packing_area, pickup_location: h.pickup_location.trim(), delivery_location: h.delivery_location.trim(),
  transport_type: h.transport_type, transport_type_other: h.transport_type_other, supplier_name: h.supplier_name.trim(), special_instructions: h.note.trim(),
  booking_date: h.booking_date, internal_notes: h.internal_notes.trim(),
})

/** Tài xế Brotex = lần điều xe: chưa có thì thêm, đổi người thì "Đổi tài xế/xe", xoá trống thì huỷ lần đó */
async function syncTrips(bookingId: string, unitId: string, v: Pick<UnitVals, 'driver' | 'del' | 'pickup_at' | 'delivery_at'>, supplier: string, known: UnitTrip[]) {
  const { trips } = await loadBookingBrotex(bookingId)
  for (const [purpose, d, at] of [['pack', v.driver, v.pickup_at], ['deliver', v.del, v.delivery_at]] as const) {
    const cur = activeTrip(trips, unitId, purpose), old = activeTrip(known, unitId, purpose)
    if (sameDrv(d, tripDrv(cur))) continue
    if (cur?.id !== old?.id || !sameDrv(tripDrv(cur), tripDrv(old))) throw new Error('Tài xế của xe này vừa được người khác đổi. Hãy tải lại trang.')
    if (isEmpty(d)) { if (cur) await cancelTrip(cur, 'Bỏ tài xế trên thẻ xe'); continue }
    if (!at) continue
    const t = { purpose, trip_at: at, supplier_name: cur?.supplier_name || supplier, driver_name: d.name.trim(), driver_phone: d.phone.trim(), truck_plate: up(d.plate), notes: '' }
    if (cur) await replaceTrip(cur, { ...t, notes: cur.notes ?? '' })
    else await addTrip(unitId, t)
  }
}

/** Lưu một thẻ xe đã có: chỉ gửi những ô đã đổi, khoá theo phiên bản của xe */
export async function saveUnitCard(c: SaveCtx, b: Booking, u: BookingUnit, trips: UnitTrip[], edits: Partial<UnitVals>): Promise<void> {
  const old = valsOf(u, b, trips), v = { ...old, ...edits }
  const patch: Partial<BookingUnit> = {}
  const text = (k: 'container_no' | 'seal_no' | 'notes', x: string) => { if ((u[k] ?? '') !== x) patch[k] = x || null }
  if ('container_no' in edits) text('container_no', up(v.container_no))
  if ('seal_no' in edits) text('seal_no', up(v.seal_no))
  if ('notes' in edits) text('notes', v.notes.trim())
  const type = v.vehicle_type.trim()
  if ('vehicle_type' in edits && type !== old.vehicle_type.trim()) {
    patch.vehicle_type = type || null
    patch.vehicle_type_id = type ? await vehicleTypeId(c, type) : null
  }
  for (const k of ['pickup_at', 'delivery_at'] as const) if (!sameTime(v[k], old[k])) patch[k] = v[k]
  if (v.inspection !== old.inspection) patch.inspection = v.inspection
  if (c.has21) {
    if (v.need_co !== old.need_co) patch.need_co = !!v.need_co
    if (v.need_quarantine !== old.need_quarantine) patch.need_quarantine = v.need_quarantine
    for (const k of ['cutoff_at', 'empty_return_at', 'order_expiry_at'] as const) if (!sameTime(v[k], old[k])) patch[k] = v[k]
  }
  if (!c.brotex && !sameDrv(v.driver, old.driver))
    Object.assign(patch, { driver_name: v.driver.name.trim() || null, driver_phone: v.driver.phone.trim() || null, truck_plate: up(v.driver.plate) || null })
  const cur = Object.keys(patch).length ? await updateUnit(u, patch) : u
  if (!sameTime(v.packed_at, old.packed_at) || !sameTime(v.delivered_at, old.delivered_at)) {
    const now = unitStage(u)
    const list = boardStages(b.transport_type, { insp: v.inspection, co: v.need_co ?? c.brotex }, now)
    await setStage({ unit_id: u.id, version: cur.version }, stageForTimes(list, now, v.packed_at, v.delivered_at), v.packed_at, v.delivered_at)
  }
  if (c.brotex && (!sameDrv(v.driver, old.driver) || !sameDrv(v.del, old.del))) await syncTrips(b.id, u.id, v, b.supplier_name ?? '', trips)
  if ('vehicle_type_id' in patch) await syncVehicleType(b.id)
  await keepDrivers(c, c.brotex ? [v.driver, v.del] : [v.driver])
}

async function vehicleTypeId(c: SaveCtx, name: string): Promise<string | null> {
  const find = (l: { id: string; name: string }[]) => l.find((x) => x.name.trim().toLowerCase() === name.toLowerCase())?.id ?? null
  const id = find(c.master.vehicle_type)
  if (id) return id
  await saveMaster(c.orgId, 'vehicle_type', { name }).catch(() => {})
  return find(await loadMaster(c.orgId, 'vehicle_type'))
}
/** Loại xe chung của booking theo các xe khi mọi xe cùng một loại (danh sách, bộ lọc loại xe) */
async function syncVehicleType(bookingId: string) {
  const { booking: b, units } = await getBooking(bookingId)
  const live = units.filter((u) => u.status !== 'Cancelled')
  if (!live.length || new Set(live.map((u) => u.vehicle_type ?? '')).size > 1 || live[0].vehicle_type === b.vehicle_type) return
  await updateBooking(b, { vehicle_type: live[0].vehicle_type, vehicle_type_id: live[0].vehicle_type_id }).catch(() => {})
}

/** Lưu đầu booking (tên khách, tuyến, loại hình…); các xe giữ nguyên */
export async function saveHead(c: SaveCtx, b: Booking, units: BookingUnit[], h: Head): Promise<void> {
  const d = headDraft(bookingDraftOf(b), h)
  await saveBooking(c.orgId, d, units.map(unitDraftOf), newMaster(c, h, []))
}

/** Thêm xe vào booking đã có */
export async function addUnits(c: SaveCtx, bookingId: string, list: UnitVals[]): Promise<void> {
  const { booking: b, units } = await getBooking(bookingId)
  await saveBooking(c.orgId, { ...bookingDraftOf(b), unit_count: Math.max(b.unit_count, units.length + list.length) },
    [...units.map(unitDraftOf), ...list.map((v) => draftOf(v, c))], newMaster(c, headOf(b), list.map((v) => v.vehicle_type)))
  await afterAdd(c, b.id, b.supplier_name ?? '', units.length, list)
}

/**
 * Dang 28/12: xoá hẳn một xe ĐÃ HUỶ khỏi shipment (gõ dư). Dùng luồng lưu có sẵn: xe không có trong danh sách thì database xoá,
 * đánh lại số thứ tự, cùng một lần ghi. Không xoá: xe cuối cùng, xe có lịch sử điều xe, xe còn phí cảng / cược.
 */
export async function deleteCancelledUnit(c: SaveCtx, bookingId: string, unitId: string): Promise<void> {
  const { booking: b, units } = await getBooking(bookingId)
  const u = units.find((x) => x.id === unitId)
  if (!u) throw new Error('Xe này đã được xoá.')
  if (u.status !== 'Cancelled') throw new Error('Chỉ xoá được xe đã huỷ. Hãy tải lại trang.')
  const rest = units.filter((x) => x.id !== unitId)
  if (!rest.length) throw new Error('Shipment phải còn ít nhất một xe. Muốn bỏ hết thì xoá cả shipment ở thẻ Khác.')
  const [trips, fees] = await Promise.all((['unit_trips', 'port_fees'] as const).map((t) => supabase.from(t).select('id', { count: 'exact', head: true }).eq('unit_id', unitId)))
  if (trips.error ?? fees.error) throw trips.error ?? fees.error
  if (fees.count) throw new Error('Xe này còn khoản phí cảng / cược: xoá hoặc chuyển khoản đó ở thẻ Chi phí trước.')
  if (trips.count) throw new Error('Xe này đã có lịch sử điều xe nên không xoá được, chỉ để ở trạng thái Đã huỷ.')
  await saveBooking(c.orgId, { ...bookingDraftOf(b), unit_count: rest.length }, rest.map(unitDraftOf), [])
  await syncVehicleType(bookingId)
}

export async function createBooking(c: SaveCtx, h: Head, list: UnitVals[]): Promise<Booking> {
  const first = (k: 'pickup_at' | 'cutoff_at' | 'empty_return_at' | 'order_expiry_at') =>
    list.map((v) => v[k]).filter((x): x is string => !!x).sort((a, z) => Date.parse(a) - Date.parse(z))[0] ?? null
  const b = await saveBooking(c.orgId, headDraft({
    booking_date: h.booking_date, transport_type: h.transport_type, customer_name: '', pickup_location: '', delivery_location: '', transport_at: first('pickup_at'),
    vehicle_type: list[0]?.vehicle_type.trim() ?? '', unit_count: list.length, supplier_name: '', status: 'New', special_instructions: '', internal_notes: '',
    cutoff_at: first('cutoff_at'), empty_return_at: first('empty_return_at'), order_expiry_at: first('order_expiry_at'), packing_area: '',
  }, h), list.map((v) => draftOf(v, c)), newMaster(c, h, list.map((v) => v.vehicle_type)))
  await afterAdd(c, b.id, h.supplier_name.trim(), 0, list).catch((e) => {
    throw Object.assign(new Error(`Shipment ${b.booking_code} đã tạo, nhưng chưa lưu được tài xế: ${(e as Error).message}`), { bookingId: b.id })
  })
  return b
}

async function afterAdd(c: SaveCtx, bookingId: string, supplier: string, from: number, list: UnitVals[]) {
  if (c.brotex) {
    const { units } = await getBooking(bookingId)
    for (const [i, v] of list.entries()) if (units[from + i]) await syncTrips(bookingId, units[from + i].id, v, supplier, [])
  }
  await keepDrivers(c, list.flatMap((v) => (c.brotex ? [v.driver, v.del] : [v.driver])))
}

/** Database đã có migration 0021 chưa (chỉ nhớ khi đã có) */
let ok21 = false
export async function probe0021(): Promise<boolean> {
  if (ok21) return true
  const { error } = await supabase.from('booking_units').select('need_co').limit(1)
  // chỉ coi là chưa có khi đúng lỗi thiếu cột; mất mạng thì không báo nhầm
  if (error && !(error.code === '42703' || error.code === 'PGRST204')) return true
  ok21 = !error
  return ok21
}

export const stageOf = (u: BookingUnit): ContStage => unitStage(u)
