// Phí cảng & cược cont (Dang duyệt 22/12/2026, mock /mnt/project-files/mock-mobile/phi-cang-cuoc.html). Bảng public.port_fees, migration 0018.
// Mỗi dòng = một khoản phí của booking (thường là hàng nhập khẩu). "Mình chi" = có hoá đơn, thu lại khách; "Khách tự trả" / người khác trả (0024, gõ tay tên) = chỉ ghi để biết.
import type { PortFeeKind, PortFeeRow } from './database.types'
import { isOffline, offlineSpans } from './offlineData'
import { isMissingTable, monthRange } from './quarantine'
import { supabase } from './supabase'
import { fmtDate, vnToday } from './time'

export type PortFee = PortFeeRow & {
  bookings?: { booking_code: string; customer_name: string } | null
  booking_units?: { container_no: string | null; seq: number | null } | null
}
export type PortFeeField = 'paid_on' | 'unit_id' | 'fee_kind' | 'place' | 'payer' | 'amount' | 'invoice_no' | 'collected'
  | 'deposit_state' | 'refunded_on' | 'notes' | 'payer_name' | 'fee_name'

export const MISSING_PORT_MSG = 'Cần chạy migration 0018 (bảng Phí cảng & cược) trên database trước khi dùng phần này.'
export const PORT_CONFLICT_MSG = 'Khoản này vừa được người khác sửa. Hãy tải lại trang.'

export const KIND_LABEL: Record<PortFeeKind, string> = {
  import_delivery: 'Phí làm hàng nhập',
  lift: 'Phí nâng hạ',
  cont_deposit: 'Cược cont',
  repair_deposit: 'Cược sửa chữa cont',
  repair_fee: 'Phí sửa chữa cont',
  extra: 'Phí phát sinh',
  other: 'Phí khác',
}
export const KINDS = Object.keys(KIND_LABEL) as PortFeeKind[]
/** Cược (có Đang giữ / Đã hoàn), không phải phí thu lại khách */
export const isDeposit = (k: PortFeeKind) => k === 'repair_deposit' || k === 'cont_deposit'
export const PAYER_LABEL = { us: 'Mình chi', customer: 'Khách tự trả', other: 'Người khác' } as const
/** Tên người trả để hiện: tên gõ tay nếu có */
export const payerText = (r: Pick<PortFeeRow, 'payer' | 'payer_name'>) => (r.payer === 'other' && r.payer_name) || PAYER_LABEL[r.payer]
/** Tên phí để hiện: "Phí khác" có tên gõ tay thì dùng tên đó */
export const kindText = (r: Pick<PortFeeRow, 'fee_kind' | 'fee_name'>) => (r.fee_kind === 'other' && r.fee_name) || KIND_LABEL[r.fee_kind]
export type PortFeePatch = Partial<Pick<PortFeeRow, PortFeeField>>
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
/** Chữ trong ô Ai trả / Loại phí → cột cần ghi: đúng mục có sẵn thì lấy mục đó, còn lại là tên gõ tay */
export function payerPatch(text: string) {
  const k = (Object.keys(PAYER_LABEL) as (keyof typeof PAYER_LABEL)[]).find((x) => same(PAYER_LABEL[x], text))
  return { payer: k ?? 'other', payer_name: k ? null : text.trim() } as const
}
export function kindPatch(text: string) {
  const k = KINDS.find((x) => same(KIND_LABEL[x], text))
  return { fee_kind: k ?? 'other', fee_name: k ? null : text.trim() } as const
}
export const DEPOSIT_LABEL = { holding: 'Đang giữ', refunded: 'Đã hoàn' } as const
/** Gợi ý ô Nơi thu (gõ tự do được) */
export const PLACE_HINTS = ['Cát Lái', 'SP-ITC', 'Cái Mép (TCIT)', 'Cái Mép (CMIT)', 'Hiệp Phước', 'Depot Tân Cảng', 'Depot Phước Long']

export interface PortTotals {
  count: number
  /** Mình đã chi: tổng mọi khoản "Mình chi" */
  paid: number
  /** Khách còn nợ: khoản "Mình chi" (không tính cược) chưa tick Đã thu khách */
  owed: number
  owedCount: number
  /** Cược đang giữ: cược mình chi, chưa hoàn */
  holding: number
  holdingCount: number
  /** Khách tự trả: chỉ để biết */
  customerPaid: number
  /** Người khác trả: chỉ để biết */
  otherPaid: number
}
type TotRow = Pick<PortFeeRow, 'fee_kind' | 'payer' | 'amount' | 'collected' | 'deposit_state'>
export function portTotals(rows: TotRow[]): PortTotals {
  const t: PortTotals = { count: rows.length, paid: 0, owed: 0, owedCount: 0, holding: 0, holdingCount: 0, customerPaid: 0, otherPaid: 0 }
  for (const r of rows) {
    const a = Number(r.amount ?? 0) || 0
    if (r.payer === 'customer') { t.customerPaid += a; continue }
    if (r.payer === 'other') { t.otherPaid += a; continue }
    t.paid += a
    if (isDeposit(r.fee_kind)) {
      if (r.deposit_state !== 'refunded') { t.holding += a; t.holdingCount++ }
    } else if (!r.collected) { t.owed += a; t.owedCount++ }
  }
  return t
}

const SELECT = '*, bookings(booking_code, customer_name), booking_units(container_no, seq)'

/** Phí của một booking, mới nhất trước. Bảng chưa có → missing */
export async function loadBookingFees(bookingId: string): Promise<{ rows: PortFee[]; missing: boolean }> {
  const { data, error } = await supabase.from('port_fees').select(SELECT).eq('booking_id', bookingId)
    .order('paid_on', { ascending: false }).order('created_at', { ascending: false })
  if (error) {
    if (isMissingTable(error)) return { rows: [], missing: true }
    throw error
  }
  return { rows: (data ?? []) as unknown as PortFee[], missing: false }
}

/** Trang tổng hợp: theo tháng (ngày chi), khách, nơi thu */
/** Mọi khoản trong 13 tháng, để xem khi mất mạng */
export const loadPortFeesWide = (orgId: string, s = offlineSpans().month13) => fetchPortFees(orgId, s.from, s.to, '', '')
export async function loadPortFees(orgId: string, month: string, customer: string, place: string): Promise<{ rows: PortFee[]; missing: boolean }> {
  const [from, to] = monthRange(month)
  if (!isOffline()) return fetchPortFees(orgId, from, to, customer, place)
  const r = await loadPortFeesWide(orgId)
  return { ...r, rows: r.rows.filter((x) => x.paid_on >= from && x.paid_on <= to && (!customer || x.bookings?.customer_name === customer) && (!place || x.place === place)) }
}
async function fetchPortFees(orgId: string, from: string, to: string, customer: string, place: string): Promise<{ rows: PortFee[]; missing: boolean }> {
  let q = supabase.from('port_fees').select(customer ? SELECT.replace('bookings(', 'bookings!inner(') : SELECT)
    .eq('org_id', orgId).gte('paid_on', from).lte('paid_on', to)
  if (customer) q = q.eq('bookings.customer_name', customer)
  if (place) q = q.eq('place', place)
  const { data, error } = await q.order('paid_on', { ascending: false }).order('created_at', { ascending: false })
  if (error) {
    if (isMissingTable(error)) return { rows: [], missing: true }
    throw error
  }
  return { rows: (data ?? []) as unknown as PortFee[], missing: false }
}

/** Tổng Tổng quan: khoản mình chi chưa thu lại khách (mọi tháng). Bảng chưa có → null */
export async function loadPortDebt(orgId: string): Promise<PortTotals | null> {
  const { data, error } = await supabase.from('port_fees').select('fee_kind, payer, amount, collected, deposit_state')
    .eq('org_id', orgId).eq('payer', 'us').or('collected.eq.false,deposit_state.eq.holding')
  if (error) {
    if (isMissingTable(error)) return null
    throw error
  }
  return portTotals((data ?? []) as TotRow[])
}

/** Tổng phí "Mình chi" theo booking (dòng nhỏ dưới booking nhập khẩu trong danh sách). Lỗi / chưa có bảng → rỗng */
export async function loadFeeSums(orgId: string, bookingIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!bookingIds.length) return out
  if (isOffline()) {
    for (const r of (await loadPortFeesWide(orgId)).rows) if (r.payer === 'us') out.set(r.booking_id, (out.get(r.booking_id) ?? 0) + (Number(r.amount ?? 0) || 0))
    return out
  }
  const { data, error } = await supabase.from('port_fees').select('booking_id, amount')
    .eq('org_id', orgId).eq('payer', 'us').in('booking_id', bookingIds.slice(0, 300))
  if (error) return out
  for (const r of (data ?? []) as { booking_id: string; amount: number | null }[])
    out.set(r.booking_id, (out.get(r.booking_id) ?? 0) + (Number(r.amount ?? 0) || 0))
  return out
}

export async function addPortFee(orgId: string, bookingId: string, unitId: string | null): Promise<PortFee> {
  const { data, error } = await supabase.from('port_fees')
    .insert({ org_id: orgId, booking_id: bookingId, unit_id: unitId, paid_on: vnToday() }).select(SELECT).single()
  if (error) throw isMissingTable(error) ? new Error(MISSING_PORT_MSG) : error
  return data as unknown as PortFee
}

/** Sửa một ô, có kiểm version: 0 dòng → người khác vừa sửa */
export async function updatePortFee(id: string, version: number, patch: PortFeePatch): Promise<PortFee> {
  const { data, error } = await supabase.from('port_fees').update(patch).eq('id', id).eq('version', version).select(SELECT)
  if (error && /payer_check|payer_name|fee_name/.test(error.message ?? '')) throw new Error('Phần gõ tên này cần chạy migration 0024 trên database trước.')
  if (error) throw /port_fees_fee_kind_check/.test(error.message ?? '') ? new Error('Loại phí này cần chạy migration 0021 trên database trước.') : error
  if (!data?.length) throw new Error(PORT_CONFLICT_MSG)
  return data[0] as unknown as PortFee
}

/** Tên người trả / tên phí đã từng gõ, để gợi ý. Chưa có cột (trước 0024) → rỗng */
export async function loadFeeNames(orgId: string): Promise<{ payers: string[]; kinds: string[] }> {
  const { data, error } = await supabase.from('port_fees').select('payer_name, fee_name').eq('org_id', orgId)
    .or('payer_name.not.is.null,fee_name.not.is.null').order('created_at', { ascending: false }).limit(1000)
  if (error) return { payers: [], kinds: [] }
  return feeNames((data ?? []) as Pick<PortFeeRow, 'payer_name' | 'fee_name'>[])
}
export function feeNames(rows: Pick<PortFeeRow, 'payer_name' | 'fee_name'>[]): { payers: string[]; kinds: string[] } {
  const uniq = (l: (string | null | undefined)[]) => [...new Map(l.filter((x): x is string => !!x).map((x) => [x.toLowerCase(), x])).values()].sort((a, b) => a.localeCompare(b, 'vi'))
  return { payers: uniq(rows.map((r) => r.payer_name)), kinds: uniq(rows.map((r) => r.fee_name)) }
}

export async function deletePortFee(id: string): Promise<void> {
  const { error } = await supabase.from('port_fees').delete().eq('id', id)
  if (error) throw error
}

/** Tên cont để hiện: số cont, hoặc "Xe n", trống = CFS */
export const contLabel = (f: Pick<PortFee, 'unit_id' | 'booking_units'>) =>
  !f.unit_id ? 'CFS / không cont' : f.booking_units?.container_no || (f.booking_units?.seq ? `Xe ${f.booking_units.seq}` : 'Cont')

/** Xuất Excel trang tổng hợp: dòng SUM trên đầu, mới nhất ở trên */
export async function exportPortExcel(title: string, fileName: string, rows: PortFee[]): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  const ws = wb.addWorksheet('Phí cảng & cược', { views: [{ state: 'frozen', ySplit: 4 }] })
  ws.columns = [14, 16, 22, 16, 24, 16, 13, 15, 14, 12, 12, 12, 30].map((width) => ({ width }))
  ws.addRow([title]).font = { bold: true, size: 14 }
  const t = portTotals(rows)
  ws.addRow([`Mình đã chi ${t.paid.toLocaleString('de-DE')} · Khách còn nợ ${t.owed.toLocaleString('de-DE')} · Cược đang giữ ${t.holding.toLocaleString('de-DE')} · Khách tự trả ${t.customerPaid.toLocaleString('de-DE')}${t.otherPaid ? ` · Người khác trả ${t.otherPaid.toLocaleString('de-DE')}` : ''}`])
  const head = ws.addRow(['Ngày chi', 'Shipment', 'Khách', 'Cont', 'Loại phí', 'Nơi thu', 'Ai trả', 'Số tiền', 'Số HĐ', 'Đã thu khách', 'Cược', 'Ngày hoàn', 'Ghi chú'])
  head.font = { bold: true }
  const sum = ws.addRow([`SUM · Mình chi`, '', '', '', '', '', '', t.paid, '', '', '', '', ''])
  sum.font = { bold: true }
  sum.eachCell({ includeEmpty: true }, (c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } } })
  for (const r of rows) {
    ws.addRow([fmtDate(r.paid_on), r.bookings?.booking_code ?? '', r.bookings?.customer_name ?? '', contLabel(r), kindText(r),
      r.place ?? '', payerText(r), r.amount, r.invoice_no ?? '', r.payer === 'us' ? (r.collected ? 'Có' : 'Chưa') : '',
      r.deposit_state ? DEPOSIT_LABEL[r.deposit_state] : '', r.refunded_on ? fmtDate(r.refunded_on) : '', r.notes ?? ''])
  }
  ws.getColumn(8).numFmt = '#,##0'
  const buf = await wb.xlsx.writeBuffer()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
