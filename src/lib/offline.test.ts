import { describe, expect, it } from 'vitest'
import cfg from '../../vite.config.ts?raw'
import { OFFLINE_TABLES, warmPick } from './offline'

describe('xem khi mất mạng', () => {
  it('không giữ bản sao giá mua / báo giá / lịch sử; khớp vite.config', () => {
    for (const t of ['unit_buy_prices', 'supplier_rates', 'customer_quotes', 'customer_quote_lines', 'audit_logs', 'buy_price_viewers', 'export_history'])
      expect(OFFLINE_TABLES).not.toContain(t)
    const m = cfg.match(/rest\\\/v1\\\/\(([^)]*)\)/)
    expect(m?.[1].split('|').sort()).toEqual([...OFFLINE_TABLES].sort())
  })
  it('giữ được dữ liệu từ máy chủ khác tên miền (khớp từ ký tự đầu)', () => {
    const src = cfg.match(/urlPattern: \/(.*)\/,/)![1]
    expect(new RegExp(src).exec('https://abc.supabase.co/rest/v1/bookings?select=*')?.index).toBe(0)
    expect(new RegExp(src).test('https://abc.supabase.co/rest/v1/unit_buy_prices?select=*')).toBe(false)
  })
  it('tải sẵn booking chưa xong + giao trong 14 ngày', () => {
    const now = Date.parse('2026-12-21T00:00:00Z')
    expect(warmPick([
      { id: 'a', status: 'In Transit', transport_at: '2026-10-01T00:00:00Z' },
      { id: 'b', status: 'Delivered', transport_at: '2026-12-15T00:00:00Z' },
      { id: 'c', status: 'Delivered', transport_at: '2026-11-01T00:00:00Z' },
      { id: 'd', status: 'Cancelled', transport_at: '2026-12-20T00:00:00Z' },
    ], now)).toEqual(['a', 'b'])
  })
})
