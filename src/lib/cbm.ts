// Kích thước lòng thùng (mét) và CBM (Dang 29/12, migration 0025).
// Loại xe giữ số chuẩn; giá nhà vận tải chỉ ghi số riêng khi xe của họ khác chuẩn (trống = theo loại xe).
import type { MasterItem } from './master'
import { norm } from './rates'

export interface Dims { len_m?: number | null; width_m?: number | null; height_m?: number | null }
export type DimKey = keyof Dims
export const DIMS: { key: DimKey; label: string; max: number }[] = [
  { key: 'len_m', label: 'Dài', max: 20 }, { key: 'width_m', label: 'Rộng', max: 5 }, { key: 'height_m', label: 'Cao', max: 5 },
]
export type DimText = Record<DimKey, string>
export const NO_DIMS: DimText = { len_m: '', width_m: '', height_m: '' }

/** Database đã có cột kích thước chưa (migration 0025). Danh mục còn trống thì coi như có, để nhập được loại xe đầu tiên */
export const hasDimColumns = (types: MasterItem[]) => !types.length || types.some((t) => 'len_m' in t)

export const cbm = (d: Dims | null | undefined): number | null =>
  d?.len_m && d.width_m && d.height_m ? Number(d.len_m) * Number(d.width_m) * Number(d.height_m) : null
const vi = (n: number, min = 0, max = 2) => n.toLocaleString('de-DE', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: false })
export const cbmText = (d: Dims | null | undefined) => { const v = cbm(d); return v === null ? '' : `${vi(v, 1, 1)} CBM` }
/** "6,2×2,1×2,2 m" */
export const dimsText = (d: Dims | null | undefined) => (cbm(d) === null ? '' : `${DIMS.map((x) => vi(Number(d![x.key]))).join('×')} m`)

export const dimDraft = (d: Dims | null | undefined): DimText =>
  cbm(d) === null ? { ...NO_DIMS } : { len_m: vi(Number(d!.len_m)), width_m: vi(Number(d!.width_m)), height_m: vi(Number(d!.height_m)) }
const num = (s: string) => (/^\d+([.,]\d{0,2})?$/.test(s.trim()) ? Number(s.trim().replace(',', '.')) : NaN)
/** Chữ đang gõ → số; dùng để hiện CBM ngay khi gõ. Thiếu ô hoặc sai thì CBM trống */
export const dimLive = (t: DimText): Dims => ({ len_m: num(t.len_m) || null, width_m: num(t.width_m) || null, height_m: num(t.height_m) || null })
/** Để lưu: trống cả ba → null cả ba; thiếu hoặc sai → báo lỗi */
export function dimValues(t: DimText): { len_m: number | null; width_m: number | null; height_m: number | null } {
  if (DIMS.every((x) => !t[x.key].trim())) return { len_m: null, width_m: null, height_m: null }
  if (DIMS.some((x) => !t[x.key].trim())) throw new Error('Kích thước: nhập đủ Dài, Rộng, Cao, hoặc để trống cả ba.')
  for (const x of DIMS) {
    const n = num(t[x.key])
    if (!(n > 0 && n <= x.max)) throw new Error(`Kích thước: ${x.label} phải là số mét, tối đa ${x.max} m, 2 số lẻ (ví dụ 6,2).`)
  }
  return { len_m: num(t.len_m), width_m: num(t.width_m), height_m: num(t.height_m) }
}
export const sameDims = (a: Dims | null | undefined, b: Dims | null | undefined) => DIMS.every((x) => Number(a?.[x.key] ?? 0) === Number(b?.[x.key] ?? 0))

/** Kích thước chuẩn của loại xe (không phân biệt dấu, hoa thường) */
export function typeDims(types: MasterItem[], name: string | null | undefined): Dims | null {
  const k = norm(name)
  return k ? types.find((t) => norm(t.name) === k && cbm(t) !== null) ?? null : null
}
/** Kích thước của một giá: số riêng của nhà vận tải, không có thì theo loại xe */
export const rateDims = (r: Dims & { vehicle_type: string | null }, types: MasterItem[]): Dims | null => (cbm(r) !== null ? r : typeDims(types, r.vehicle_type))
