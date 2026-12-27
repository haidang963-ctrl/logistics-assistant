// Gợi ý ở mọi ô nhập = Danh mục + tên đã dùng trong bảng giá, báo giá, shipment, phí (Dang 27/12: danh sách chỉ có 8 địa điểm).
// Chỉ để gợi ý: khi lưu, app vẫn so với Danh mục thật (inMaster) nên tên chưa có vẫn được hỏi lưu vào Danh mục.
import { useEffect, useState } from 'react'
import { useAuth, useOrg } from './auth'
import type { Driver } from './drivers'
import type { MasterItem, MasterKind, MasterLists } from './master'
import { norm } from './rates'
import { supabase } from './supabase'

type Text = string | null | undefined
export interface UsedNames extends Partial<Record<MasterKind, Text[]>> {
  place?: Text[]
  driver?: { name: Text; phone: Text; plate: Text }[]
}

/** Thêm tên đã dùng vào danh mục: không lặp (bỏ dấu, hoa thường), tên đã tắt trong Danh mục vẫn không hiện */
export function withUsed(master: MasterLists, used: UsedNames): MasterLists {
  const merge = (kind: MasterKind): MasterItem[] => {
    const seen = new Set(master[kind].map((i) => norm(i.name)))
    const more: MasterItem[] = []
    for (const v of used[kind] ?? []) {
      const name = (v ?? '').trim(), k = norm(name)
      if (!k || seen.has(k)) continue
      seen.add(k)
      more.push({ id: `used:${k}`, name, active: true, version: 0 })
    }
    return [...master[kind], ...more].sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }))
  }
  return { customer: merge('customer'), supplier: merge('supplier'), location: merge('location'), vehicle_type: merge('vehicle_type') }
}

/** Tên không lặp, xếp A→Z */
export function uniqNames(list: Text[]): string[] {
  const m = new Map<string, string>()
  for (const v of list) { const k = norm(v); if (k && !m.has(k)) m.set(k, v!.trim()) }
  return [...m.values()].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }))
}

/** Danh sách tài xế + tài xế đã ghi trong shipment nhưng chưa lưu (kèm SĐT, biển số lần gần nhất) */
export function withUsedDrivers(drivers: Driver[], used: UsedNames): Driver[] {
  const seen = new Set(drivers.map((d) => norm(d.name)))
  const more: Driver[] = []
  for (const u of used.driver ?? []) {
    const k = norm(u.name)
    if (!k || seen.has(k)) continue
    seen.add(k)
    more.push({ id: `used:${k}`, name: u.name!.trim(), phone: u.phone || null, truck_plate: u.plate || null, supplier_name: null, active: true, version: 0 } as Driver)
  }
  return [...drivers, ...more].sort((a, b) => a.name.localeCompare(b.name, 'vi'))
}

type Row = Record<string, string | null>
/** Bảng nào chưa có hoặc không được xem thì bỏ qua (giá mua: RLS trả về rỗng) */
export async function loadUsedNames(orgId: string): Promise<UsedNames> {
  const get = async (table: string, cols: string): Promise<Row[]> => {
    const { data } = await supabase.from(table as never).select(cols).eq('org_id', orgId).order('created_at', { ascending: false }).limit(1000)
    return (data ?? []) as unknown as Row[]
  }
  const [rates, quotes, bookings, units, trips, fees, drivers] = await Promise.all([
    get('supplier_rates', 'supplier_name, route_from, route_to, vehicle_type'),
    get('customer_quotes', 'customer_name, customer_quote_lines(route_from, route_to, vehicle_type)'),
    get('bookings', 'customer_name, supplier_name, pickup_location, delivery_location, vehicle_type'),
    get('booking_units', 'vehicle_type, driver_name, driver_phone, truck_plate'),
    get('unit_trips', 'supplier_name, driver_name, driver_phone, truck_plate'),
    get('port_fees', 'place'),
    get('drivers', 'supplier_name'),
  ])
  const lines = quotes.flatMap((q) => (q.customer_quote_lines ?? []) as unknown as Row[])
  return {
    customer: [...quotes, ...bookings].map((r) => r.customer_name),
    supplier: [...rates, ...bookings, ...trips, ...drivers].map((r) => r.supplier_name),
    location: [...[...rates, ...lines].flatMap((r) => [r.route_from, r.route_to]), ...bookings.flatMap((r) => [r.pickup_location, r.delivery_location])],
    vehicle_type: [...rates, ...lines, ...bookings, ...units].map((r) => r.vehicle_type),
    place: fees.map((r) => r.place),
    driver: [...units, ...trips].map((r) => ({ name: r.driver_name, phone: r.driver_phone, plate: r.truck_plate })),
  }
}

let cache: { key: string; at: number; data: Promise<UsedNames> } | null = null
/** Tên đã dùng, giữ 60 giây; `refresh` đổi thì tải lại */
export function useUsedNames(refresh?: unknown): UsedNames {
  const { orgId } = useOrg()
  const userId = useAuth().session?.user.id ?? ''
  const [used, setUsed] = useState<UsedNames>({})
  useEffect(() => {
    let on = true
    const key = `${orgId}|${userId}`
    if (!cache || cache.key !== key || refresh !== undefined || Date.now() - cache.at > 60_000) cache = { key, at: Date.now(), data: loadUsedNames(orgId) }
    cache.data.then((u) => { if (on) setUsed(u) }).catch(() => { cache = null })
    return () => { on = false }
  }, [orgId, userId, refresh])
  return used
}
