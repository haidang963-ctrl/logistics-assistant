import { describe, expect, it } from 'vitest'
import { bookingDeliverAt, bookingPackAt } from './bookings'

describe('ngày đóng / giao của booking lấy từ xe (cùng quy tắc migration 0019)', () => {
  const units = [
    { status: 'New', pickup_at: '2026-12-25T01:00:00Z', delivery_at: '2026-12-25T08:00:00Z' },
    { status: 'Cancelled', pickup_at: '2026-12-20T01:00:00Z', delivery_at: '2026-12-20T08:00:00Z' },
    { status: 'Dispatched', pickup_at: '2026-12-26T01:00:00Z', delivery_at: null },
  ]
  it('đóng = sớm nhất của xe chưa huỷ, dù ngày của booking còn cũ', () => {
    expect(bookingPackAt({ transport_at: '2026-12-23T01:00:00Z' }, units)).toBe('2026-12-25T01:00:00Z')
  })
  it('xe chưa có ngày thì lấy ngày của booking', () => {
    expect(bookingPackAt({ transport_at: '2026-12-23T01:00:00Z' }, [{ status: 'New', pickup_at: null }])).toBe('2026-12-23T01:00:00Z')
  })
  it('giao = sớm nhất của xe chưa huỷ', () => {
    expect(bookingDeliverAt(units)).toBe('2026-12-25T08:00:00Z')
    expect(bookingDeliverAt([])).toBeNull()
  })
})
