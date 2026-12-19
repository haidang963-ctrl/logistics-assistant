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
  /** customers, migration 0010 */
  company_name?: string | null
  contact_name?: string | null
  contact_phone?: string | null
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
  if (kind === 'customer') {
    // migration 0010: sent only when filled in or already present, so customers still save before 0010 is run
    for (const k of ['company_name', 'contact_name', 'contact_phone'] as const) {
      const v = item[k]?.trim() || null
      if (v !== null || k in item) fields[k] = v
    }
  }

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

/** Case-insensitive match against master data */
export function inMaster(list: MasterItem[], name: string | null | undefined): boolean {
  const n = (name ?? '').trim().toLowerCase()
  return !n || list.some((i) => i.name.trim().toLowerCase() === n)
}
