// Gói 2D: danh sách Tài xế (migration 0008). Picking a driver fills phone + plate; bookings, containers and trips
// still store the driver as text, so nothing breaks before the migration (the list is then simply empty).
import { supabase } from './supabase'
import type { DriverRow } from './database.types'

export type Driver = DriverRow

const notMigrated = (e: { code?: string; message?: string }) => e.code === 'PGRST205' || e.code === '42P01' || /drivers/.test(e.message ?? '')

export async function loadDrivers(orgId: string): Promise<Driver[]> {
  const { data, error } = await supabase.from('drivers').select('*').eq('org_id', orgId).order('name').limit(5000)
  if (error) {
    if (notMigrated(error)) return []
    throw error
  }
  return data ?? []
}

export interface DriverDraft { id?: string; version?: number; name: string; phone: string; truck_plate: string; supplier_name: string; notes: string; active: boolean }

export async function saveDriver(orgId: string, d: DriverDraft): Promise<void> {
  const fields = {
    name: d.name.trim(), phone: d.phone.trim() || null, truck_plate: d.truck_plate.trim().toUpperCase() || null,
    supplier_name: d.supplier_name.trim() || null, notes: d.notes.trim() || null, active: d.active,
  }
  if (d.id) {
    const { data, error } = await supabase.from('drivers').update(fields).eq('id', d.id).eq('version', d.version ?? 0).select('id')
    if (error) throw friendly(error)
    if (!data?.length) throw new Error('Tài xế này vừa được người khác cập nhật. Hãy tải lại.')
  } else {
    const { error } = await supabase.from('drivers').insert({ ...fields, org_id: orgId })
    if (error) throw friendly(error)
  }
}

function friendly(e: { code?: string; message?: string }) {
  if (e.code === '23505') return new Error('Đã có tài xế cùng tên và số điện thoại.')
  if (notMigrated(e)) return new Error('Cơ sở dữ liệu chưa có danh sách tài xế (cần chạy migration 0008).')
  return e
}

/** Driver whose name matches what was typed (case-insensitive); the first active one when names repeat. */
export function findDriver(list: Driver[], name: string): Driver | undefined {
  const n = name.trim().toLowerCase()
  if (!n) return undefined
  return list.find((d) => d.active && d.name.trim().toLowerCase() === n)
}

/** Suggestion text after the name in the list: "0909… · 51C-… · NVT" */
export const driverHint = (d: Driver) => [d.phone, d.truck_plate, d.supplier_name].filter(Boolean).join(' · ')
