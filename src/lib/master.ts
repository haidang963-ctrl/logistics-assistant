import { supabase } from './supabase'

export type MasterKind = 'customer' | 'supplier' | 'location' | 'vehicle_type'
export const MASTER_TABLE = {
  customer: 'customers',
  supplier: 'suppliers',
  location: 'locations',
  vehicle_type: 'vehicle_types',
} as const
export const MASTER_LABEL: Record<MasterKind, string> = {
  customer: 'Khách hàng',
  supplier: 'Nhà vận tải',
  location: 'Địa điểm',
  vehicle_type: 'Loại xe/container',
}

export interface MasterItem {
  id: string
  name: string
  active: boolean
  phone?: string | null
  email?: string | null
  address?: string | null
  tax_code?: string | null
  notes?: string | null
  /** customers (0010), suppliers (0016); contact_* also locations (0016) */
  company_name?: string | null
  contact_name?: string | null
  contact_phone?: string | null
  /** locations, migration 0016: link bản đồ */
  map_url?: string | null
  /** vehicle_types, migration 0025: lòng thùng chuẩn (mét) */
  len_m?: number | null
  width_m?: number | null
  height_m?: number | null
  version: number
}

export type MasterLists = Record<MasterKind, MasterItem[]>

export async function loadMaster(orgId: string, kind: MasterKind): Promise<MasterItem[]> {
  const { data, error } = await supabase.from(MASTER_TABLE[kind]).select('*').eq('org_id', orgId).order('name')
  if (error) throw error
  return (data ?? []) as MasterItem[]
}

export async function loadAllMaster(orgId: string): Promise<MasterLists> {
  const [customer, supplier, location, vehicle_type] = await Promise.all(
    (['customer', 'supplier', 'location', 'vehicle_type'] as const).map((k) => loadMaster(orgId, k)),
  )
  return { customer, supplier, location, vehicle_type }
}

export async function saveMaster(orgId: string, kind: MasterKind, item: Partial<MasterItem>): Promise<void> {
  const table = MASTER_TABLE[kind]
  const fields: Record<string, unknown> = { name: item.name?.trim(), notes: item.notes || null, active: item.active ?? true }
  if (kind === 'customer' || kind === 'supplier') {
    Object.assign(fields, { phone: item.phone || null, email: item.email || null, address: item.address || null, tax_code: item.tax_code || null })
  }
  if (kind === 'location') fields.address = item.address || null
  // customers: migration 0010; suppliers + locations: migration 0016. Sent only when filled in or already present,
  // so a row still saves on a database without the column.
  const extra = kind === 'customer' ? ['company_name', 'contact_name', 'contact_phone', 'map_url'] as const
    : kind === 'supplier' ? ['company_name', 'contact_name', 'contact_phone'] as const
    : kind === 'location' ? ['contact_name', 'contact_phone', 'map_url'] as const : [] as const
  for (const k of extra) {
    const v = item[k]?.trim() || null
    if (v !== null || k in item) fields[k] = v
  }
  if (kind === 'vehicle_type' && 'len_m' in item) Object.assign(fields, { len_m: item.len_m ?? null, width_m: item.width_m ?? null, height_m: item.height_m ?? null })
  if (typeof fields.map_url === 'string' && !isMapUrl(fields.map_url))
    throw new Error('Vị trí phải là link bắt đầu bằng https:// (ví dụ link chia sẻ từ Google Maps), không có khoảng trắng.')

  if (item.id) {
    const { data, error } = await supabase
      .from(table)
      .update(fields as never) // one code path for 4 tables with slightly different columns
      .eq('id', item.id)
      .eq('version', item.version ?? 0)
      .select('id')
    if (error) throw error
    if (!data?.length) throw new Error('Mục này vừa được người khác cập nhật. Hãy tải lại.')
  } else {
    const { error } = await supabase.from(table).insert({ ...fields, org_id: orgId, name: String(fields.name) } as never)
    if (error) throw error
  }
}

/** A map link the database accepts (0016: http/https, no spaces, ≤ 500 characters) */
export function isMapUrl(v: string): boolean {
  return v.length <= 500 && /^https?:\/\/\S+$/i.test(v)
}

/** Case-insensitive match against master data */
export function inMaster(list: MasterItem[], name: string | null | undefined): boolean {
  const n = (name ?? '').trim().toLowerCase()
  return !n || list.some((i) => i.name.trim().toLowerCase() === n)
}
