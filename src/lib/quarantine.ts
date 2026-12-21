// Trang Kiểm dịch (Dang duyệt 22/12/2026, mock docs/mock/kiem-dich.html). Bảng public.quarantine_lots, migration 0017.
// Mỗi dòng = một lần nộp hồ sơ kiểm dịch của một khách. Cột total do database tự tính (tổng 3 phí).
import type { QuarantineLotRow } from './database.types'
import { supabase } from './supabase'
import { fmtDate, vnToday } from './time'

export type QuarantineLot = QuarantineLotRow
/** Các ô sửa được trên trang */
export type QuarantineField = 'filed_on' | 'lot_code' | 'lot_count' | 'fee_kd' | 'fee_ops' | 'fee_advance' | 'notes'

export const MISSING_TABLE_MSG = 'Cần chạy migration 0017 (bảng Kiểm dịch) trên database trước khi dùng trang này.'
export const CONFLICT_MSG = 'Dòng này vừa được người khác sửa. Hãy tải lại trang.'

/** Lỗi "bảng chưa có": PostgREST PGRST205, Postgres 42P01 */
export function isMissingTable(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code
  return code === 'PGRST205' || code === '42P01'
}

/** Tháng dạng "YYYY-MM" → [ngày đầu, ngày cuối] "YYYY-MM-DD" */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return [`${month}-01`, `${month}-${String(last).padStart(2, '0')}`]
}
/** "2026-12" → "Tháng 12/2026" */
export const monthLabel = (month: string) => `Tháng ${month.slice(5, 7)}/${month.slice(0, 4)}`
/** count tháng gần nhất tính từ tháng hiện tại (giờ VN), mới nhất trước */
export function recentMonths(count = 13, today = vnToday()): string[] {
  let y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7))
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    if (--m === 0) { m = 12; y-- }
  }
  return out
}
/** Ngày nộp cho dòng mới: hôm nay nếu đang xem tháng này, nếu không thì ngày 1 của tháng đang xem (để dòng mới không biến mất) */
export function newRowDate(month: string, today = vnToday()): string {
  return today.startsWith(month) ? today : `${month}-01`
}

/** Khách mặc định: khách đã chọn lần trước, nếu không thì khách có chữ "beauty", nếu không thì khách đầu tiên */
export function pickCustomer(names: string[], saved: string | null): string {
  if (saved && names.includes(saved)) return saved
  return names.find((n) => n.toLowerCase().includes('beauty')) ?? names[0] ?? ''
}

export interface QuarantineTotals { rows: number; lots: number; feeKd: number; feeOps: number; feeAdvance: number; total: number }
/** Tổng phía app (dòng SUM / các ô trên điện thoại) */
export function quarantineTotals(rows: Pick<QuarantineLot, 'lot_count' | 'fee_kd' | 'fee_ops' | 'fee_advance'>[]): QuarantineTotals {
  const n = (v: number | null | undefined) => Number(v ?? 0) || 0
  const t = { rows: rows.length, lots: 0, feeKd: 0, feeOps: 0, feeAdvance: 0, total: 0 }
  for (const r of rows) {
    t.lots += n(r.lot_count)
    t.feeKd += n(r.fee_kd)
    t.feeOps += n(r.fee_ops)
    t.feeAdvance += n(r.fee_advance)
  }
  t.total = t.feeKd + t.feeOps + t.feeAdvance
  return t
}

/** Danh sách theo khách + tháng, mới nhất trước. Bảng chưa có → missing = true, rows = [] */
export async function loadQuarantine(orgId: string, customer: string, month: string): Promise<{ rows: QuarantineLot[]; missing: boolean }> {
  const [from, to] = monthRange(month)
  const { data, error } = await supabase.from('quarantine_lots').select('*')
    .eq('org_id', orgId).eq('customer_name', customer).gte('filed_on', from).lte('filed_on', to)
    .order('filed_on', { ascending: false }).order('created_at', { ascending: false })
  if (error) {
    if (isMissingTable(error)) return { rows: [], missing: true }
    throw error
  }
  return { rows: (data ?? []) as QuarantineLot[], missing: false }
}

export async function addQuarantine(orgId: string, customer: string, filedOn: string): Promise<QuarantineLot> {
  const { data, error } = await supabase.from('quarantine_lots')
    .insert({ org_id: orgId, customer_name: customer, filed_on: filedOn }).select('*').single()
  if (error) throw isMissingTable(error) ? new Error(MISSING_TABLE_MSG) : error
  return data as QuarantineLot
}

/** Sửa một ô, có kiểm version: 0 dòng → người khác vừa sửa */
export async function updateQuarantine(id: string, version: number, patch: Partial<Pick<QuarantineLot, QuarantineField>>): Promise<QuarantineLot> {
  const { data, error } = await supabase.from('quarantine_lots').update(patch).eq('id', id).eq('version', version).select('*')
  if (error) throw error
  if (!data?.length) throw new Error(CONFLICT_MSG)
  return data[0] as QuarantineLot
}

export async function deleteQuarantine(id: string): Promise<void> {
  const { error } = await supabase.from('quarantine_lots').delete().eq('id', id)
  if (error) throw error
}

/** Xuất Excel theo tháng: dòng SUM đậm trên đầu, mới nhất ở trên */
export async function exportQuarantineExcel(customer: string, month: string, rows: QuarantineLot[]): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  const ws = wb.addWorksheet('Kiểm dịch', { views: [{ state: 'frozen', ySplit: 4 }] })
  const money = '#,##0'
  ws.columns = [
    { width: 14 }, { width: 24 }, { width: 9 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 16 }, { width: 32 },
  ]
  ws.addRow([`KIỂM DỊCH - ${customer.toUpperCase()} - ${monthLabel(month).toUpperCase()}`]).font = { bold: true, size: 14 }
  ws.mergeCells(1, 1, 1, 8)
  ws.addRow([])
  const head = ws.addRow(['Ngày nộp KD', 'Mã số lô KD', 'Số lô', 'Phí KD (HĐ)', 'Phí DV OPS', 'Phí chi hộ', 'Tổng', 'Ghi chú'])
  head.font = { bold: true }
  head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } } })
  const t = quarantineTotals(rows)
  const sum = ws.addRow([`SUM · ${t.rows} lần nộp`, '', t.lots, t.feeKd, t.feeOps, t.feeAdvance, t.total, ''])
  sum.font = { bold: true }
  sum.eachCell({ includeEmpty: true }, (c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } } })
  for (const r of rows) {
    ws.addRow([fmtDate(r.filed_on), r.lot_code ?? '', r.lot_count, r.fee_kd, r.fee_ops, r.fee_advance, Number(r.total ?? 0), r.notes ?? ''])
  }
  for (const c of [3, 4, 5, 6, 7]) ws.getColumn(c).numFmt = c === 3 ? '#,##0' : money
  const buf = await wb.xlsx.writeBuffer()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = quarantineFileName(customer, month)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
/** "Kiem dich Beauty 12.2026.xlsx" (bỏ ký tự không hợp lệ trong tên file) */
export const quarantineFileName = (customer: string, month: string) =>
  `Kiểm dịch ${customer.replace(/[\\/:*?"<>|]/g, ' ').trim()} ${month.slice(5, 7)}.${month.slice(0, 4)}.xlsx`
