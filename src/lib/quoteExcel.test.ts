import { describe, expect, it } from 'vitest'
import { lineMatch, options, quoteLines, quotesSheet, ratesSheet, routeKey, routeOpt, sortRates, typeOpt } from './quoteExcel'
import type { Quote } from './quotes'
import type { SupplierRate } from './rates'

const rate = (o: Partial<SupplierRate>) => ({ id: 'r', is_current: true, cancelled: false, supplier_name: '[TEST] NVT', route_from: 'KCN A', route_to: 'CẢNG CÁT LÁI', vehicle_type: 'Tải 5T',
  base_price: 2_200_000, fuel_pct: 2.5, off_route_charge: null, inspection_charge: null, waiting_charge: 500_000, loading_charge: null, vat_included: false, conditions: null,
  effective_date: '2026-12-21', expiry_date: null, ...o }) as SupplierRate
const line = (o: object) => ({ route_from: 'KCN A', route_to: 'CẢNG CÁT LÁI', vehicle_type: 'Tải 5T', price: 3_000_000, fuel_pct: null, off_route_charge: null, inspection_charge: null,
  waiting_charge: null, loading_charge: null, notes: null, ...o })
const quote = { id: 'q', quote_code: 'BG-2612-0001', customer_name: '[TEST] KH', quote_date: '2026-12-20', valid_to: null, status: 'sent', vat_text: 'Chưa gồm VAT 8%', internal_notes: 'BÍ MẬT',
  customer_quote_lines: [line({ seq: 2, vehicle_type: 'Tải 2T' }), line({ seq: 1 }), line({ seq: 3, route_to: 'ĐỨC HÒA' })] } as unknown as Quote

describe('lọc và xuất Excel báo giá', () => {
  it('danh sách chọn: gộp tên viết khác nhau, bỏ trống, 2T trước 10T', () => {
    expect(options([rate({ vehicle_type: 'Tải 10T' }), rate({ vehicle_type: 'tải 2t' }), rate({ vehicle_type: 'Tải  2T' }), rate({ vehicle_type: null })].map(typeOpt)).map((o) => o.label)).toEqual(['tải 2t', 'Tải 10T'])
    expect(options([rate({}), rate({ route_to: 'Cảng Cát Lái' }), rate({ route_from: null, route_to: null })].map(routeOpt)).map((o) => o.label)).toEqual(['KCN A → CẢNG CÁT LÁI'])
  })
  it('tuyến có chiều đi, một dòng phải khớp cả tuyến lẫn loại xe', () => {
    const f = { route: routeKey(rate({})), type: typeOpt(rate({})).key }
    expect(lineMatch(rate({}), f)).toBe(true)
    expect(lineMatch(rate({ route_from: 'CẢNG CÁT LÁI', route_to: 'KCN A' }), f)).toBe(false)
    expect(quoteLines(quote, f).map((l) => l.seq)).toEqual([1])
    expect(quoteLines(quote, { route: routeKey({ route_from: 'KCN A', route_to: 'ĐỨC HÒA' }), type: typeOpt({ vehicle_type: 'Tải 2T' }).key })).toEqual([])
  })
  it('xếp theo cột: A→Z, Z→A, 2T trước 10T, ô trống luôn ở cuối', () => {
    const l = ['Tải 10T', null, 'Tải 2T'].map((vehicle_type) => rate({ vehicle_type }))
    expect(sortRates(l, { key: 'type', desc: false }).map((r) => r.vehicle_type)).toEqual(['Tải 2T', 'Tải 10T', null])
    expect(sortRates(l, { key: 'type', desc: true }).map((r) => r.vehicle_type)).toEqual(['Tải 10T', 'Tải 2T', null])
  })
  it('xếp theo đơn giá: rẻ → đắt và ngược lại', () => {
    const l = [3_000_000, 900_000, 2_000_000].map((base_price) => rate({ base_price }))
    expect(sortRates(l, { key: 'price', desc: false }).map((r) => r.base_price)).toEqual([900_000, 2_000_000, 3_000_000])
    expect(sortRates(l, { key: 'price', desc: true })[0].base_price).toBe(3_000_000)
  })
  it('Excel: tiền là số, đủ cột; file khách không có ghi chú nội bộ', () => {
    const a = ratesSheet([rate({})], '', '2026-12-27')
    expect(a.file).toBe('GIA-NVT_NOI-BO_2026-12-27.xlsx')
    expect(a.rows[0].slice(0, 11)).toEqual(['[TEST] NVT', 'KCN A', 'CẢNG CÁT LÁI', 'Tải 5T', null, null, null, null, 2_200_000, 'Chưa VAT', 2.5])
    const c = ratesSheet([rate({}), rate({ len_m: 6.1, width_m: 2, height_m: 2.1 })], '', '2026-12-27', [{ id: 't', name: 'TẢI 5T', active: true, version: 1, len_m: 6.2, width_m: 2.1, height_m: 2.2 }])
    expect(c.rows.map((r) => r.slice(4, 8))).toEqual([[6.2, 2.1, 2.2, 28.6], [6.1, 2, 2.1, 25.6]])
    const b = quotesSheet([quote], { route: '', type: '' }, '', '2026-12-27')
    expect(b.rows.map((r) => [r[0], r[6], r[7], r[8]])).toEqual([['BG-2612-0001', 'CẢNG CÁT LÁI', 'Tải 5T', 3_000_000], ['BG-2612-0001', 'CẢNG CÁT LÁI', 'Tải 2T', 3_000_000], ['BG-2612-0001', 'ĐỨC HÒA', 'Tải 5T', 3_000_000]])
    expect(JSON.stringify(b)).not.toMatch(/BÍ MẬT|giá mua|lãi/i)
    for (const s of [a, b]) { expect(s.head.length).toBe(s.widths.length); for (const r of s.rows) expect(r.length).toBe(s.head.length) }
  })
})
