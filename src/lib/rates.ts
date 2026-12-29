// Phase 3A: Giá nhà vận tải (giá mua) + Tra giá (migration 0011).
// Buy prices are readable only by the owner and the members the owner allows (database RLS); everybody else gets
// an empty list, and the screen says so. A price change inserts a new version; nothing is ever deleted.
import { isOffline } from './offlineData'
import { supabase } from './supabase'
import { vnToday, addDays } from './time'

export interface SupplierRate {
  id: string
  org_id: string
  rate_group_id: string
  version_no: number
  is_current: boolean
  supplier_id: string | null
  supplier_name: string
  route_from: string | null
  route_to: string | null
  vehicle_type: string | null
  base_price: number
  fuel_pct: number | null
  off_route_charge: number | null
  inspection_charge: number | null
  waiting_charge: number | null
  loading_charge: number | null
  vat_included: boolean
  conditions: string | null
  effective_date: string | null
  expiry_date: string | null
  /** 0025: lòng thùng riêng của nhà vận tải này (mét); trống = theo loại xe */
  len_m?: number | null
  width_m?: number | null
  height_m?: number | null
  cancelled: boolean
  cancel_reason: string | null
  created_at: string
  updated_at: string
  created_by: string | null
}

/** The 5 surcharge columns (Dang 19/12: each its own column) */
export const SURCHARGES = [
  { key: 'fuel_pct', label: 'PT xăng dầu', unit: '% đơn giá', pct: true },
  { key: 'off_route_charge', label: 'PT hạ trái tuyến', unit: '/chuyến', pct: false },
  { key: 'inspection_charge', label: 'PT kiểm hoá', unit: '/lần', pct: false },
  { key: 'waiting_charge', label: 'Neo xe', unit: '/ngày', pct: false },
  { key: 'loading_charge', label: 'Nâng hạ', unit: '/lần', pct: false },
] as const
export type SurchargeKey = (typeof SURCHARGES)[number]['key']

export interface RateDraft {
  supplier_name: string
  route_from: string
  route_to: string
  vehicle_type: string
  base_price: string // digits only, VND
  fuel_pct: string
  off_route_charge: string
  inspection_charge: string
  waiting_charge: string
  loading_charge: string
  vat_included: boolean
  conditions: string
  effective_date: string // YYYY-MM-DD or ''
  expiry_date: string
}

export const blankRate = (): RateDraft => ({
  supplier_name: '', route_from: '', route_to: '', vehicle_type: '', base_price: '', fuel_pct: '', off_route_charge: '',
  inspection_charge: '', waiting_charge: '', loading_charge: '', vat_included: false, conditions: '',
  effective_date: vnToday(), expiry_date: '',
})

const s = (n: number | null | undefined) => (n == null ? '' : String(Math.round(Number(n) * 100) / 100))
export const rateDraft = (r: SupplierRate): RateDraft => ({
  supplier_name: r.supplier_name, route_from: r.route_from ?? '', route_to: r.route_to ?? '', vehicle_type: r.vehicle_type ?? '',
  base_price: s(r.base_price), fuel_pct: s(r.fuel_pct), off_route_charge: s(r.off_route_charge),
  inspection_charge: s(r.inspection_charge), waiting_charge: s(r.waiting_charge), loading_charge: s(r.loading_charge),
  vat_included: r.vat_included, conditions: r.conditions ?? '', effective_date: r.effective_date ?? '', expiry_date: r.expiry_date ?? '',
})

const notMigrated = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST202' || e.code === 'PGRST204' || e.code === '42703' || /fuel_pct|save_supplier_rate|can_see_buy_price|buy_price_viewers/.test(e.message ?? '')
export const NOT_MIGRATED = 'Cơ sở dữ liệu chưa có phần Báo giá (cần chạy migration 0011).'

const BUY_OK = 'la-offline-buy' // xoá khi đăng xuất (auth.tsx)
/** Bị thu quyền xem giá mua: xoá luôn giá mua đã lưu trên máy */
async function rememberBuy(orgId: string, ok: boolean) {
  if (typeof localStorage === 'undefined') return
  if (ok) { localStorage.setItem(BUY_OK, orgId); return }
  if (!localStorage.getItem(BUY_OK)) return
  if (typeof caches !== 'undefined') try {
    const c = await caches.open('la-data')
    for (const k of await c.keys()) if (/\/rest\/v1\/(supplier_rates|unit_buy_prices)\?/.test(k.url)) await c.delete(k)
  } catch { return } // lần sau thử lại
  localStorage.removeItem(BUY_OK)
}

/** Can the signed-in user see buy prices? null = database not migrated yet */
export async function canSeeBuyPrice(orgId: string): Promise<boolean | null> {
  // Quyền xem là câu hỏi POST nên không có bản sao: nhớ kết quả lần cuối lúc có mạng
  if (isOffline()) return localStorage.getItem(BUY_OK) === orgId
  const { data, error } = await supabase.rpc('can_see_buy_price' as never, { p_org: orgId } as never)
  if (error) {
    if (notMigrated(error)) return null
    throw error
  }
  await rememberBuy(orgId, data as unknown as boolean)
  return data as unknown as boolean
}

/** All versions (current + history) of every price of the organization */
export async function loadRates(orgId: string): Promise<SupplierRate[]> {
  const { data, error } = await supabase.from('supplier_rates' as never).select('*').eq('org_id', orgId)
    .order('supplier_name').order('version_no', { ascending: false }).limit(10000)
  if (error) throw error
  return (data ?? []) as unknown as SupplierRate[]
}

// Số trong app (Dang 29/12): phẩy ngăn hàng nghìn, chấm cho số lẻ, tối đa 2 số lẻ: 6,000,000 · 735,012.12
export const fmtNum = (n: number, max = 2, min = 0) => n.toLocaleString('en-US', { maximumFractionDigits: max, minimumFractionDigits: min })
/** Chữ tiền đang gõ hoặc dán → số dạng chữ: "735,012.12" → "735012.12". Kiểu cũ "4.500.000" vẫn hiểu là 4500000 (sau chấm quá 2 số = hàng nghìn) */
export function moneyDigits(t: string): string {
  if (/\..*,\d{1,2}\D*$/.test(t)) t = t.replace(/\./g, '').replace(',', '.') // dán kiểu 1.234,56
  const p = t.replace(/[^\d.]/g, '').split('.')
  if (p.length === 1) return p[0]
  return p.length > 2 || p[1].length > 2 ? p.join('') : `${p[0] || '0'}.${p[1]}`
}
/** Tiền để hiện. Chữ đang gõ (từ moneyDigits) thì giữ nguyên phần lẻ gõ dở */
export const fmtMoney = (n: number | string | null | undefined) => {
  if (n === null || n === undefined || n === '') return ''
  if (typeof n === 'string') {
    const m = /^(\d+)(\.\d{0,2})?$/.exec(n)
    if (m) return fmtNum(Number(m[1])) + (m[2] ?? '')
  }
  const v = Math.round(Number(n) * 100) / 100
  return Number.isFinite(v) ? fmtNum(v, 2, Number.isInteger(v) ? 0 : 2) : ''
}
export const fmtPct = (n: number | string | null | undefined) =>
  n === null || n === undefined || n === '' ? '' : `${String(Number(n))}%`
/** Ô % và mét: bàn phím điện thoại có thể chỉ có dấu phẩy, tự đổi thành chấm */
export const decimalText = (t: string) => t.replace(/,/g, '.').replace(/[^\d.]/g, '')
/** Định dạng ô tiền trong Excel */
export const moneyFmt = (v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? '#,##0.00' : '#,##0')

function payload(d: RateDraft) {
  const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))
  return {
    supplier_name: d.supplier_name.trim(), route_from: d.route_from.trim(), route_to: d.route_to.trim(),
    vehicle_type: d.vehicle_type.trim(), base_price: num(d.base_price), fuel_pct: num(d.fuel_pct),
    off_route_charge: num(d.off_route_charge), inspection_charge: num(d.inspection_charge),
    waiting_charge: num(d.waiting_charge), loading_charge: num(d.loading_charge), vat_included: d.vat_included,
    conditions: d.conditions.trim(), effective_date: d.effective_date || null, expiry_date: d.expiry_date || null,
  }
}

function friendly(e: { code?: string; message?: string }): Error {
  if (notMigrated(e)) return new Error(NOT_MIGRATED)
  if (e.code === 'PT409') return new Error('Giá này vừa được người khác cập nhật. Hãy tải lại.')
  if (e.code === '23514') return new Error('Giá trị không hợp lệ (số âm, % ngoài 0–100 hoặc ngày hết hạn trước ngày bắt đầu).')
  return new Error(e.message ?? 'Lỗi không rõ')
}

/** New price (group null) or "Cập nhật giá" of the current version of a group */
export async function saveRate(orgId: string, d: RateDraft, current?: SupplierRate, dims?: { len_m: number | null; width_m: number | null; height_m: number | null }): Promise<void> {
  const { error } = await supabase.rpc('save_supplier_rate' as never, {
    p_org: orgId, p_group: current?.rate_group_id ?? null, p_expected_version: current?.version_no ?? null, p_rate: { ...payload(d), ...dims },
  } as never)
  if (error) throw friendly(error)
}

export async function cancelRate(r: SupplierRate, reason: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_supplier_rate' as never, { p_id: r.id, p_expected_version: r.version_no, p_reason: reason } as never)
  if (error) throw friendly(error)
}

export type RateState = 'active' | 'expiring' | 'expired' | 'future' | 'cancelled' | 'old'
export const STATE_LABEL: Record<RateState, string> = {
  active: 'Còn hiệu lực', expiring: 'Sắp hết hạn', expired: 'Hết hiệu lực', future: 'Chưa tới ngày', cancelled: 'Đã huỷ', old: 'Giá cũ',
}

export function rateState(r: SupplierRate, today = vnToday()): RateState {
  if (!r.is_current) return 'old'
  if (r.cancelled) return 'cancelled'
  if (r.effective_date && r.effective_date > today) return 'future'
  if (r.expiry_date && r.expiry_date < today) return 'expired'
  if (r.expiry_date && r.expiry_date <= addDays(today, 7)) return 'expiring'
  return 'active'
}
export const isUsable = (st: RateState) => st === 'active' || st === 'expiring'

/** Forgiving comparison of place / customer / vehicle-type names: no accents, no case, no spaces or punctuation
 *  ("Cảng Cát Lái" = "cang cat lai", "40'HC" = "40 HC"). */
export const norm = (v: string | null | undefined) => (v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]/g, '')

export interface LookupResult { exact: SupplierRate[]; similar: SupplierRate[] }

/** Tra giá: usable current prices for the route + vehicle type, cheapest first. When none match the route exactly,
 *  `similar` lists prices of the same vehicle type with the same pickup OR the same delivery point. */
export function lookupRates(rates: SupplierRate[], from: string, to: string, type: string, today = vnToday()): LookupResult {
  const usable = rates.filter((r) => isUsable(rateState(r, today)))
  const sameType = (r: SupplierRate) => !type.trim() || norm(r.vehicle_type) === norm(type)
  const byPrice = (a: SupplierRate, b: SupplierRate) => Number(a.base_price) - Number(b.base_price)
  const exact = usable.filter((r) => sameType(r) && norm(r.route_from) === norm(from) && norm(r.route_to) === norm(to)).sort(byPrice)
  const similar = exact.length ? [] : usable
    .filter((r) => sameType(r) && ((from.trim() && norm(r.route_from) === norm(from)) || (to.trim() && norm(r.route_to) === norm(to))))
    .sort(byPrice)
  return { exact, similar }
}

export const routeText = (r: Pick<SupplierRate, 'route_from' | 'route_to'>) => [r.route_from, r.route_to].filter(Boolean).join(' → ')

// ---- who may see buy prices (owner decides)
export interface MemberAccess { user_id: string; role: string; name: string; allowed: boolean }

export async function loadBuyPriceAccess(orgId: string): Promise<MemberAccess[]> {
  const [m, v] = await Promise.all([
    supabase.from('organization_members').select('user_id, role, profiles(full_name, email)').eq('org_id', orgId),
    supabase.from('buy_price_viewers' as never).select('user_id').eq('org_id', orgId),
  ])
  if (m.error) throw m.error
  if (v.error) throw friendly(v.error)
  const allowed = new Set(((v.data ?? []) as { user_id: string }[]).map((x) => x.user_id))
  return ((m.data ?? []) as unknown as { user_id: string; role: string; profiles: { full_name: string | null; email: string | null } | null }[])
    .map((x) => ({ user_id: x.user_id, role: x.role, name: x.profiles?.full_name || x.profiles?.email || x.user_id, allowed: x.role === 'owner' || allowed.has(x.user_id) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function setBuyPriceAccess(orgId: string, userId: string, allow: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_buy_price_viewer' as never, { p_org: orgId, p_user: userId, p_allow: allow } as never)
  if (error) throw friendly(error)
}
