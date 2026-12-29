import { describe, expect, it } from 'vitest'
import { fmtMoney, fmtPct, lookupRates, moneyDigits, rateState, type SupplierRate } from './rates'

const r = (id: string, extra: Partial<SupplierRate>): SupplierRate => ({
  id, org_id: 'o', rate_group_id: id, version_no: 1, is_current: true, supplier_id: null, supplier_name: `NVT ${id}`,
  route_from: 'KCN Phước Đông', route_to: 'Cảng Cát Lái', vehicle_type: '40HC', base_price: 4000000, fuel_pct: null,
  off_route_charge: null, inspection_charge: null, waiting_charge: null, loading_charge: null, vat_included: false,
  conditions: null, effective_date: '2026-12-01', expiry_date: null, cancelled: false, cancel_reason: null,
  created_at: '', updated_at: '', created_by: null, ...extra,
})
const today = '2026-12-19'

describe('rates', () => {
  it('state: active / expiring (≤ 7 days) / expired / future / cancelled / old version', () => {
    expect(rateState(r('a', {}), today)).toBe('active')
    expect(rateState(r('a', { expiry_date: '2026-12-26' }), today)).toBe('expiring')
    expect(rateState(r('a', { expiry_date: '2026-12-18' }), today)).toBe('expired')
    expect(rateState(r('a', { effective_date: '2026-12-20' }), today)).toBe('future')
    expect(rateState(r('a', { cancelled: true }), today)).toBe('cancelled')
    expect(rateState(r('a', { is_current: false }), today)).toBe('old')
  })
  it('lookup: usable prices of the exact route + type, cheapest first, case-insensitive', () => {
    const list = [r('b', { base_price: 3950000 }), r('a', { base_price: 3800000, route_from: 'kcn phước đông ' }),
      r('c', { base_price: 100, cancelled: true }), r('d', { base_price: 200, vehicle_type: '20GP' }),
      r('e', { base_price: 300, is_current: false }), r('f', { base_price: 400, expiry_date: '2026-12-01' })]
    const res = lookupRates(list, 'KCN Phước Đông', 'Cảng Cát Lái', '40hc', today)
    expect(res.exact.map((x) => x.id)).toEqual(['a', 'b'])
    expect(res.similar).toEqual([])
  })
  it('lookup: no exact route → same type with the same pickup or delivery point', () => {
    const list = [r('a', { route_to: 'ICD Long Bình', base_price: 3300000 }), r('b', { route_from: 'Bình Dương', route_to: 'Cát Lái 2' })]
    const res = lookupRates(list, 'KCN Phước Đông', 'Cảng Cát Lái', '40HC', today)
    expect(res.exact).toEqual([])
    expect(res.similar.map((x) => x.id)).toEqual(['a'])
  })
  it('money: 4,500,000 format regardless of browser locale; digits back; percent with dot', () => {
    expect(fmtMoney(4500000)).toBe('4,500,000')
    expect([fmtMoney(735012.12), fmtMoney(735012.1), fmtMoney('735012.'), fmtMoney('735012.1'), fmtMoney(-1200)]).toEqual(['735,012.12', '735,012.10', '735,012.', '735,012.1', '-1,200'])
    expect(fmtMoney('')).toBe('')
    expect(['4,500,000 đ', '4.500.000 đ', '4.500', '735,012.12', '735,012.1', '735,012.', '.5', '1.234,56', '735,01', ''].map(moneyDigits)).toEqual(['4500000', '4500000', '4500', '735012.12', '735012.1', '735012.', '0.5', '1234.56', '73501', ''])
    // gõ từng phím, cả kiểu cũ dùng chấm
    const type = (s: string) => [...s].reduce((t, c) => fmtMoney(moneyDigits(t + c)), '')
    expect([type('4500000'), type('4,500,000'), type('4.500.000'), type('735012.12')]).toEqual(['4,500,000', '4,500,000', '4,500,000', '735,012.12'])
    expect(fmtPct(2.5)).toBe('2.5%')
  })
})

describe('forgiving names for price lookup', () => {
  it('ignores accents, case, spaces, punctuation', async () => {
    const { norm } = await import('./rates')
    expect(norm('Cảng Cát Lái')).toBe(norm('cang  cat lai'))
    expect(norm("40'HC")).toBe(norm('40 hc'))
    expect(norm('Đồng Nai')).toBe('dongnai')
    expect(norm('Cát Lái')).not.toBe(norm('Cái Mép'))
  })
})
