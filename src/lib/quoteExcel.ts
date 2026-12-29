// Bộ lọc tuyến / loại xe và xuất Excel danh sách cho trang Quotations (Dang 27/12).
// Hai file tách riêng: giá NVT (giá mua, chỉ nội bộ) và báo giá khách (chỉ giá bán; không giá mua, lãi, ghi chú nội bộ).
import { QUOTE_STATE_LABEL, quoteState, type Quote, type QuoteLine } from './quotes'
import { STATE_LABEL, SURCHARGES, moneyFmt, norm, rateState, routeText, type SupplierRate } from './rates'
import { cbm, rateDims } from './cbm'
import type { MasterItem } from './master'
import { fmtDate, vnToday } from './time'

type RouteLike = Pick<SupplierRate, 'route_from' | 'route_to'>
/** Khoá so sánh tuyến: bỏ dấu, hoa thường, khoảng trắng ("Cảng Cát Lái" = "cang cat lai") */
export const routeKey = (r: RouteLike) => (r.route_from || r.route_to ? `${norm(r.route_from)}>${norm(r.route_to)}` : '')

export interface Opt { key: string; label: string }
/** Danh sách chọn: không lặp, bỏ trống, xếp theo tên (Tải 2T trước Tải 10T) */
export function options(items: Opt[]): Opt[] {
  const m = new Map<string, Opt>()
  for (const o of items) if (o.key && !m.has(o.key)) m.set(o.key, o)
  return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi', { numeric: true }))
}
export const routeOpt = (r: RouteLike): Opt => ({ key: routeKey(r), label: routeText(r) })
export const typeOpt = (r: { vehicle_type: string | null }): Opt => ({ key: norm(r.vehicle_type), label: (r.vehicle_type ?? '').trim() })

export type SortKey = 'supplier' | 'route' | 'type' | 'price'
export interface Sort { key: SortKey; desc: boolean }
/** Xếp theo cột đã bấm; bằng nhau thì theo nhà vận tải → tuyến → loại xe. Ô trống luôn ở cuối. */
export function sortRates(rates: SupplierRate[], s: Sort): SupplierRate[] {
  type TextKey = Exclude<SortKey, 'price'>
  const val: Record<TextKey, (r: SupplierRate) => string> = { supplier: (r) => r.supplier_name, route: routeText, type: (r) => (r.vehicle_type ?? '').trim() }
  const cmp = (a: string, b: string, dir: number) => (!a || !b ? Number(!a) - Number(!b) : a.localeCompare(b, 'vi', { numeric: true }) * dir)
  const first = (a: SupplierRate, b: SupplierRate) => {
    const dir = s.desc ? -1 : 1
    return s.key === 'price' ? (Number(a.base_price) - Number(b.base_price)) * dir : cmp(val[s.key](a), val[s.key](b), dir)
  }
  const rest = (['supplier', 'route', 'type'] as TextKey[]).filter((k) => k !== s.key)
  return [...rates].sort((a, b) => first(a, b) || rest.reduce((n, k) => n || cmp(val[k](a), val[k](b), 1), 0))
}

export interface LineFilter { route: string; type: string }
export const lineMatch = (l: RouteLike & { vehicle_type: string | null }, f: LineFilter) =>
  (!f.route || routeKey(l) === f.route) && (!f.type || norm(l.vehicle_type) === f.type)
/** Các tuyến của phiếu khớp bộ lọc (cùng một dòng phải khớp cả tuyến lẫn loại xe) */
export const quoteLines = (q: Quote, f: LineFilter): QuoteLine[] =>
  [...(q.customer_quote_lines ?? [])].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)).filter((l) => lineMatch(l, f))

type CellV = string | number | null
export interface Sheet { name: string; title: string; note: string; file: string; head: string[]; widths: number[]; rows: CellV[][] }
const EXTRA_HEAD = SURCHARGES.map((s) => (s.pct ? `${s.label} (%)` : `${s.label} ${s.unit}`))
const extras = (r: Pick<SupplierRate, (typeof SURCHARGES)[number]['key']>): CellV[] => SURCHARGES.map((s) => (r[s.key] == null ? null : Number(r[s.key])))

export function ratesSheet(rates: SupplierRate[], note: string, today = vnToday(), types: MasterItem[] = []): Sheet {
  const size = (r: SupplierRate): CellV[] => { const d = rateDims(r, types), v = cbm(d); return v === null ? [null, null, null, null] : [Number(d!.len_m), Number(d!.width_m), Number(d!.height_m), Math.round(v * 10) / 10] }
  return {
    name: 'Giá nhà vận tải', title: 'BẢNG GIÁ NHÀ VẬN TẢI · NỘI BỘ, KHÔNG GỬI KHÁCH', note, file: `GIA-NVT_NOI-BO_${today}.xlsx`,
    head: ['Nhà vận tải', 'Điểm lấy hàng', 'Điểm giao hàng', 'Loại xe', 'Dài (m)', 'Rộng (m)', 'Cao (m)', 'CBM', 'Đơn giá', 'VAT', ...EXTRA_HEAD, 'Hiệu lực từ', 'Đến ngày', 'Trạng thái', 'Điều kiện'],
    widths: [24, 32, 36, 12, 8, 8, 8, 8, 14, 13, 12, 15, 13, 12, 12, 13, 13, 15, 36],
    rows: rates.map((r) => [r.supplier_name, r.route_from, r.route_to, r.vehicle_type, ...size(r), Number(r.base_price), r.vat_included ? 'Đã gồm VAT' : 'Chưa VAT', ...extras(r),
      r.effective_date ? fmtDate(r.effective_date) : '', r.expiry_date ? fmtDate(r.expiry_date) : 'Chưa hạn', STATE_LABEL[rateState(r, today)], r.conditions]),
  }
}

export function quotesSheet(quotes: Quote[], f: LineFilter, note: string, today = vnToday()): Sheet {
  return {
    name: 'Báo giá khách', title: 'DANH SÁCH BÁO GIÁ KHÁCH HÀNG', note, file: `BAO-GIA-KHACH_${today}.xlsx`,
    head: ['Số phiếu', 'Khách hàng', 'Ngày báo giá', 'Hiệu lực đến', 'Trạng thái', 'Điểm lấy hàng', 'Điểm giao hàng', 'Loại xe', 'Giá bán', 'VAT', ...EXTRA_HEAD],
    widths: [15, 28, 13, 13, 15, 32, 36, 12, 14, 18, 12, 15, 13, 12, 12],
    rows: quotes.flatMap((q) => quoteLines(q, f).map((l): CellV[] => [q.quote_code, q.customer_name, fmtDate(q.quote_date), q.valid_to ? fmtDate(q.valid_to) : '',
      QUOTE_STATE_LABEL[quoteState(q, today)], l.route_from, l.route_to, l.vehicle_type, Number(l.price), q.vat_text, ...extras(l)])),
  }
}

export async function downloadSheet(s: Sheet): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  const ws = wb.addWorksheet(s.name, { views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  ws.columns = s.widths.map((width) => ({ width }))
  ws.addRow([s.title]).font = { bold: true, size: 14 }
  ws.addRow([s.note]).font = { color: { argb: 'FF555555' } }
  ws.addRow([])
  const head = ws.addRow(s.head)
  head.height = 32
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF183B56' } }
    c.alignment = { vertical: 'middle', wrapText: true }
  })
  for (const r of s.rows) ws.addRow(r).eachCell((c) => { if (typeof c.value === 'number') c.numFmt = /\(m\)|CBM/.test(s.head[Number(c.col) - 1]) ? '0.0#' : /%/.test(s.head[Number(c.col) - 1]) ? '0.##' : moneyFmt(c.value) })
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + s.rows.length, column: s.head.length } }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = s.file
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
