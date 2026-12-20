import { describe, expect, it } from 'vitest'
import { PRINT_HEADER, copyDraft, customerRows, quoteDraft, quoteState, suggestSell, type Quote, type QuoteLine } from './quotes'

const line = (seq: number, extra: Partial<QuoteLine> = {}): QuoteLine => ({ seq, route_from: 'KCN Phước Đông', route_to: 'Cảng Cát Lái',
  vehicle_type: '40HC', price: 4500000, fuel_pct: null, off_route_charge: null, inspection_charge: null, waiting_charge: null,
  loading_charge: null, notes: null, ...extra })

describe('quotes', () => {
  it('suggested price = buy + %, rounded up to the thousand', () => {
    expect(suggestSell(3800000, 15)).toBe(4370000)
    expect(suggestSell(3333333, 10)).toBe(3667000)
    expect(suggestSell(null, 15)).toBeNull()
  })
  it('state: draft/sent past valid_to = Hết hạn; accepted stays', () => {
    expect(quoteState({ status: 'sent', valid_to: '2026-12-01' }, '2026-12-19')).toBe('expired')
    expect(quoteState({ status: 'draft', valid_to: '2026-12-19' }, '2026-12-19')).toBe('draft')
    expect(quoteState({ status: 'accepted', valid_to: '2026-12-01' }, '2026-12-19')).toBe('accepted')
  })
  it('customer rows: one column per surcharge, — when not applicable, by seq', () => {
    const rows = customerRows([line(2, { route_to: 'ICD', loading_charge: 300000 }), line(1, { fuel_pct: 5, off_route_charge: 500000 })])
    expect(PRINT_HEADER).toEqual(['STT', 'Tuyến (lấy → giao)', 'Loại xe', 'Đơn giá', 'PT xăng dầu (*)', 'PT hạ trái tuyến /chuyến',
      'PT kiểm hoá /lần', 'Neo xe /ngày', 'Nâng hạ /lần'])
    expect(rows[0]).toEqual(['1', 'KCN Phước Đông → Cảng Cát Lái', '40HC', '4.500.000', '5% đơn giá', '500.000', '—', '—', '—'])
    expect(rows[1][8]).toBe('300.000')
    expect(rows[1][4]).toBe('—')
  })
  it('draft round trip + copy keeps lines, new dates', () => {
    const q = { quote_code: 'BG-2612-0001', customer_name: 'KH', quote_date: '2026-11-01', valid_to: '2026-11-30', vat_text: 'Chưa gồm VAT 8%',
      terms: 't', internal_notes: 'n', customer_quote_lines: [line(1, { fuel_pct: 2.5 })] } as unknown as Quote
    const d = quoteDraft(q)
    expect(d.lines[0]).toMatchObject({ price: '4500000', fuel_pct: '2,5', off_route_charge: '' })
    const c = copyDraft(q)
    expect(c.lines).toEqual(d.lines)
    expect(c.quote_date).not.toBe('2026-11-01')
    expect(c.internal_notes).toBe('n')
  })
})
