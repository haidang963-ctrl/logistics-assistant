// Phase 3B: Báo giá khách hàng (migration 0012). A quotation (phiếu) BG-YYMM-0001 with route lines, each with the
// selling price and the same 5 surcharge columns as the carrier prices. Saved only through save_customer_quote
// (owner/admin/staff), never deleted (Huỷ). Print / PDF and Excel NEVER contain buy prices, margin or internal notes.
import { loadMaster } from './master'
import { isOffline } from './offlineData'
import { loadMembers } from './reminders'
import { supabase } from './supabase'
import { SURCHARGES, fmtMoney, fmtPct, routeText, type SurchargeKey } from './rates'
import { addDays, fmtDate, vnToday } from './time'

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'cancelled'
export type QuoteState = QuoteStatus | 'expired'
export const QUOTE_STATE_LABEL: Record<QuoteState, string> = {
  draft: 'Nháp', sent: 'Đã gửi', accepted: 'Khách đồng ý', rejected: 'Khách từ chối', cancelled: 'Đã huỷ', expired: 'Hết hạn',
}

export interface QuoteLine {
  id?: string
  seq?: number
  route_from: string | null
  route_to: string | null
  vehicle_type: string | null
  price: number
  fuel_pct: number | null
  off_route_charge: number | null
  inspection_charge: number | null
  waiting_charge: number | null
  loading_charge: number | null
  notes: string | null
}

export interface Quote {
  id: string
  org_id: string
  quote_code: string
  customer_id: string | null
  customer_name: string
  quote_date: string
  valid_to: string | null
  vat_text: string | null
  terms: string | null
  internal_notes: string | null
  status: QuoteStatus
  cancel_reason: string | null
  copied_from: string | null
  version: number
  created_at: string
  updated_at: string
  created_by: string | null
  customer_quote_lines?: QuoteLine[]
}

/** Form values: text inputs (money as digits, % as typed) */
export interface LineDraft {
  route_from: string
  route_to: string
  vehicle_type: string
  price: string
  fuel_pct: string
  off_route_charge: string
  inspection_charge: string
  waiting_charge: string
  loading_charge: string
}
export interface QuoteDraft {
  customer_name: string
  quote_date: string
  valid_to: string
  vat_text: string
  terms: string
  internal_notes: string
  lines: LineDraft[]
}

export const blankLine = (): LineDraft => ({ route_from: '', route_to: '', vehicle_type: '', price: '', fuel_pct: '',
  off_route_charge: '', inspection_charge: '', waiting_charge: '', loading_charge: '' })
export const DEFAULT_VAT = 'Chưa gồm VAT 8%'
export const blankQuote = (): QuoteDraft => ({ customer_name: '', quote_date: vnToday(), valid_to: addDays(vnToday(), 30),
  vat_text: DEFAULT_VAT, terms: '', internal_notes: '', lines: [blankLine()] })

const txt = (v: number | string | null | undefined) => (v === null || v === undefined ? '' : String(Number(v)))
export function quoteDraft(q: Quote): QuoteDraft {
  const lines = [...(q.customer_quote_lines ?? [])].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)).map((l) => ({
    route_from: l.route_from ?? '', route_to: l.route_to ?? '', vehicle_type: l.vehicle_type ?? '', price: txt(l.price),
    fuel_pct: l.fuel_pct === null ? '' : String(Number(l.fuel_pct)).replace('.', ','), off_route_charge: txt(l.off_route_charge),
    inspection_charge: txt(l.inspection_charge), waiting_charge: txt(l.waiting_charge), loading_charge: txt(l.loading_charge),
  }))
  return { customer_name: q.customer_name, quote_date: q.quote_date, valid_to: q.valid_to ?? '', vat_text: q.vat_text ?? '',
    terms: q.terms ?? '', internal_notes: q.internal_notes ?? '', lines: lines.length ? lines : [blankLine()] }
}

/** "Sao chép phiếu": same customer, routes, prices and conditions; new dates, back to draft */
export function copyDraft(q: Quote): QuoteDraft {
  return { ...quoteDraft(q), quote_date: vnToday(), valid_to: addDays(vnToday(), 30) }
}

export function quoteState(q: Pick<Quote, 'status' | 'valid_to'>, today = vnToday()): QuoteState {
  if ((q.status === 'draft' || q.status === 'sent') && q.valid_to && q.valid_to < today) return 'expired'
  return q.status
}

/** Suggested selling price: buy price + pct %, rounded UP to the next thousand */
export function suggestSell(buy: number | null | undefined, pct: number): number | null {
  if (buy === null || buy === undefined || !Number.isFinite(Number(buy))) return null
  return Math.ceil((Number(buy) * (1 + pct / 100)) / 1000) * 1000
}

const NOT_MIGRATED_RE = /customer_quotes|save_customer_quote|print_name/
export const QUOTES_NOT_MIGRATED = 'Cơ sở dữ liệu chưa có phần Báo giá khách hàng (cần chạy migration 0012).'
const notMigrated = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST205' || e.code === 'PGRST202' || e.code === '42P01' || e.code === '42703' || NOT_MIGRATED_RE.test(e.message ?? '')
function friendly(e: { code?: string; message?: string }): Error {
  if (notMigrated(e)) return new Error(QUOTES_NOT_MIGRATED)
  if (e.code === 'PT409') return new Error('Phiếu này vừa được người khác cập nhật. Hãy tải lại.')
  if (e.code === '23514') return new Error('Giá trị không hợp lệ (số âm, % ngoài 0–100 hoặc hiệu lực trước ngày báo giá).')
  return new Error(e.message ?? 'Lỗi không rõ')
}

/** null = database not migrated yet */
export async function loadQuotes(orgId: string): Promise<Quote[] | null> {
  const { data, error } = await supabase.from('customer_quotes' as never).select('*, customer_quote_lines(*)')
    .eq('org_id', orgId).order('quote_code', { ascending: false }).limit(2000)
  if (error) {
    if (notMigrated(error)) return null
    throw error
  }
  return (data ?? []) as unknown as Quote[]
}

export async function loadQuote(id: string, orgId: string): Promise<Quote> {
  const kept = isOffline() ? (await loadQuotes(orgId))?.find((q) => q.id === id) : undefined
  if (kept) return kept
  const { data, error } = await supabase.from('customer_quotes' as never).select('*, customer_quote_lines(*)').eq('id', id).single()
  if (error) throw friendly(error)
  return data as unknown as Quote
}

function linePayload(l: LineDraft) {
  const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))
  return { route_from: l.route_from.trim(), route_to: l.route_to.trim(), vehicle_type: l.vehicle_type.trim(), price: num(l.price) ?? '',
    fuel_pct: num(l.fuel_pct), off_route_charge: num(l.off_route_charge), inspection_charge: num(l.inspection_charge),
    waiting_charge: num(l.waiting_charge), loading_charge: num(l.loading_charge) }
}

export async function saveQuote(orgId: string, d: QuoteDraft, current?: Quote | null, copiedFrom?: string | null): Promise<Quote> {
  const { data, error } = await supabase.rpc('save_customer_quote' as never, {
    p_org: orgId, p_id: current?.id ?? null, p_expected_version: current?.version ?? null,
    p_quote: { customer_name: d.customer_name.trim(), quote_date: d.quote_date || null, valid_to: d.valid_to || null,
      vat_text: d.vat_text.trim(), terms: d.terms.trim(), internal_notes: d.internal_notes.trim(), copied_from: copiedFrom ?? null },
    p_lines: d.lines.filter((l) => l.price.trim()).map(linePayload),
  } as never)
  if (error) throw friendly(error)
  return data as unknown as Quote
}

export async function setQuoteStatus(q: Quote, status: QuoteStatus, reason?: string): Promise<void> {
  const { error } = await supabase.rpc('set_customer_quote_status' as never,
    { p_id: q.id, p_expected_version: q.version, p_status: status, p_reason: reason ?? null } as never)
  if (error) throw friendly(error)
}

// ---------------------------------------------------------------- print header (organization)
export interface PrintInfo { print_name: string; print_address: string; print_tax_code: string; print_phone: string; print_email: string }
export const PRINT_FIELDS: { key: keyof PrintInfo; label: string }[] = [
  { key: 'print_name', label: 'Tên công ty (in trên báo giá)' }, { key: 'print_address', label: 'Địa chỉ' },
  { key: 'print_tax_code', label: 'Mã số thuế' }, { key: 'print_phone', label: 'Điện thoại' }, { key: 'print_email', label: 'Email' },
]
export async function loadPrintInfo(orgId: string): Promise<PrintInfo & { name: string; logo: string | null }> {
  const { data, error } = await supabase.from('organizations').select('*').eq('id', orgId).single()
  if (error) throw error
  const o = data as Record<string, string | null>
  return { name: o.name ?? '', print_name: o.print_name ?? '', print_address: o.print_address ?? '', print_tax_code: o.print_tax_code ?? '',
    print_phone: o.print_phone ?? '', print_email: o.print_email ?? '', logo: o.print_logo ?? null }
}
/** Phần đầu phiếu in / Excel: công ty, khách hàng, người lập */
export async function loadQuoteParties(orgId: string, q: Pick<Quote, 'customer_id' | 'created_by'>) {
  if (isOffline()) { // đọc từ danh mục và thành viên đã tải sẵn
    const [info, custs, members] = await Promise.all([loadPrintInfo(orgId), loadMaster(orgId, 'customer'), loadMembers(orgId)])
    return { info, cust: (custs.find((c) => c.id === q.customer_id) ?? null) as unknown as CustomerInfo | null, by: members.find((m) => m.id === q.created_by)?.name ?? '' }
  }
  const [info, cust, by] = await Promise.all([
    loadPrintInfo(orgId),
    q.customer_id ? supabase.from('customers').select('*').eq('id', q.customer_id).maybeSingle().then((r) => r.data as CustomerInfo | null) : null,
    q.created_by ? supabase.from('profiles').select('full_name, email').eq('id', q.created_by).maybeSingle().then((r) => r.data) : null,
  ])
  return { info, cust, by: by?.full_name || by?.email || '' }
}
/** Phase 5C: logo on the printed quote (needs migration 0015) */
export async function savePrintLogo(orgId: string, logo: string | null): Promise<void> {
  const { error } = await supabase.from('organizations').update({ print_logo: logo } as never).eq('id', orgId)
  if (error) throw /print_logo/.test(error.message ?? '') ? new Error('Cần chạy migration 0015 (Phase 5) trước khi lưu logo.') : friendly(error)
}
/** Shrinks an image file to at most 480 × 160 px, PNG data URL (small enough for the database) */
export async function logoFromFile(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Chọn ảnh PNG, JPG hoặc WEBP.')
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('Không đọc được ảnh.')); i.src = url })
    const k = Math.min(1, 480 / img.width, 160 / img.height)
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const data = c.toDataURL('image/png')
    if (data.length > 400000) throw new Error('Ảnh quá lớn.')
    return data
  } finally { URL.revokeObjectURL(url) }
}
export async function savePrintInfo(orgId: string, p: PrintInfo): Promise<void> {
  const clean = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.trim() || null]))
  const { error } = await supabase.from('organizations').update(clean as never).eq('id', orgId)
  if (error) throw friendly(error)
}

// ---------------------------------------------------------------- customer-facing table (print + Excel)
export const PRINT_HEADER = ['STT', 'Tuyến (lấy → giao)', 'Loại xe', 'Đơn giá', 'PT xăng dầu (*)',
  ...SURCHARGES.filter((s) => !s.pct).map((s) => `${s.label} ${s.unit}`)]

/** Pure: the rows the customer sees. Only selling prices; nothing internal. */
export function customerRows(lines: QuoteLine[]): string[][] {
  return [...lines].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)).map((l, i) => [
    String(i + 1), routeText(l), l.vehicle_type ?? '', fmtMoney(l.price),
    l.fuel_pct === null || l.fuel_pct === undefined ? '—' : `${fmtPct(l.fuel_pct)} đơn giá`,
    ...SURCHARGES.filter((s) => !s.pct).map((s) => {
      const v = l[s.key as SurchargeKey]
      return v === null || v === undefined ? '—' : fmtMoney(v)
    }),
  ])
}
export const hasFuel = (lines: QuoteLine[]) => lines.some((l) => l.fuel_pct !== null && l.fuel_pct !== undefined)

export function quoteFileName(q: Pick<Quote, 'quote_code'>): string {
  return `BAO-GIA_${q.quote_code}.xlsx`
}

export interface CustomerInfo { company_name?: string | null; contact_name?: string | null; contact_phone?: string | null }

/** Excel for the customer: A4 landscape, same content as the printed page. */
export async function exportQuoteExcel(q: Quote, info: PrintInfo & { name: string }, cust: CustomerInfo | null, preparedBy: string): Promise<void> {
  const lines = q.customer_quote_lines ?? []
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  const ws = wb.addWorksheet('Báo giá', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } } })
  const N = PRINT_HEADER.length
  const widths = [6, 46, 10, 14, 16, 18, 14, 12, 12]
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w })
  const font = { name: 'Arial', size: 11 }
  const navy = 'FF183B56'
  const put = (r: number, text: string, opts: { bold?: boolean; size?: number; align?: 'left' | 'center' | 'right'; color?: string; from?: number; to?: number } = {}) => {
    const from = opts.from ?? 1, to = opts.to ?? N
    if (to > from) ws.mergeCells(r, from, r, to)
    const c = ws.getCell(r, from)
    c.value = text
    c.font = { ...font, bold: opts.bold, size: opts.size ?? 11, color: opts.color ? { argb: opts.color } : undefined }
    c.alignment = { horizontal: opts.align ?? 'left', vertical: 'middle', wrapText: true }
  }
  const company = info.print_name || info.name
  put(1, company.toUpperCase(), { bold: true, size: 13, to: 6 })
  put(1, `Số: ${q.quote_code}`, { bold: true, align: 'right', from: 7 })
  const contact = [info.print_address && `Địa chỉ: ${info.print_address}`, info.print_tax_code && `MST: ${info.print_tax_code}`,
    info.print_phone && `ĐT: ${info.print_phone}`, info.print_email && `Email: ${info.print_email}`].filter(Boolean).join(' · ')
  put(2, contact, { to: 6, color: 'FF555555', size: 10 })
  put(2, `Ngày: ${fmtDate(q.quote_date)}`, { align: 'right', from: 7 })
  put(4, 'BẢNG BÁO GIÁ VẬN CHUYỂN', { bold: true, size: 16, align: 'center', color: navy })
  ws.getRow(4).height = 26
  put(5, q.valid_to ? `Hiệu lực đến ${fmtDate(q.valid_to)}` : '', { align: 'center', color: 'FF555555' })
  put(7, `Kính gửi: ${q.customer_name}`, { bold: true, to: 4 })
  put(7, cust?.contact_name || cust?.contact_phone ? `Người liên hệ: ${[cust?.contact_name, cust?.contact_phone].filter(Boolean).join(' · ')}` : '', { from: 5 })
  put(8, cust?.company_name ? `Tên công ty: ${cust.company_name}` : '', { to: 4 })
  put(8, `Đơn vị tính: VND / chuyến${q.vat_text ? ` · ${q.vat_text}` : ''}`, { from: 5 })
  const thin = { style: 'thin' as const, color: { argb: 'FFBFC8D2' } }
  const border = { top: thin, left: thin, bottom: thin, right: thin }
  let r = 10
  const head = ws.getRow(r)
  PRINT_HEADER.forEach((h, i) => {
    const c = head.getCell(i + 1)
    c.value = h
    c.font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: navy } }
    c.alignment = { horizontal: i < 3 ? 'left' : 'right', vertical: 'middle', wrapText: true }
    c.border = border
  })
  head.height = 32
  for (const row of customerRows(lines)) {
    r++
    row.forEach((v, i) => {
      const c = ws.getCell(r, i + 1)
      c.value = v
      c.font = { ...font, bold: i === 3 }
      c.alignment = { horizontal: i < 3 ? 'left' : 'right', vertical: 'middle', wrapText: i === 1 }
      c.border = border
    })
  }
  r += 2
  const terms = (q.terms ?? '').split('\n').map((t) => t.trim()).filter(Boolean)
  if (q.vat_text) terms.unshift(`Giá ${q.vat_text.charAt(0).toLowerCase()}${q.vat_text.slice(1)}.`)
  if (hasFuel(lines) && !terms.some((t) => t.includes('(*)'))) terms.push('(*) Phụ thu biến động xăng dầu tính theo % đơn giá.')
  if (terms.length) {
    put(r++, 'Điều kiện:', { bold: true })
    for (const t of terms) put(r++, `• ${t}`)
  }
  r += 1
  put(r, 'XÁC NHẬN CỦA KHÁCH HÀNG', { bold: true, to: 3, align: 'center' })
  put(r, 'NGƯỜI LẬP', { bold: true, from: 6, align: 'center' })
  put(r + 1, '(ký, ghi rõ họ tên)', { to: 3, align: 'center', color: 'FF777777', size: 10 })
  put(r + 5, preparedBy, { from: 6, align: 'center' })
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = quoteFileName(q)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
