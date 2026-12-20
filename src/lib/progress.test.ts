import { describe, expect, it } from 'vitest'
import { bookingProgress } from './progress'

const u = (id: string, status: string, plate: string | null = null, driver: string | null = null) => ({ id, status, truck_plate: plate, driver_name: driver })
const at = (d: string) => `${d}T01:00:00Z` // 08:00 VN

describe('bookingProgress', () => {
  it('Brotex: least advanced container, summary per stage', () => {
    const p = bookingProgress(at('2026-12-19'), [u('a', 'Confirmed'), u('b', 'Confirmed'), u('c', 'Delivered'), u('d', 'New')],
      [{ unit_id: 'a', stage: 'waiting_co' }, { unit_id: 'b', stage: 'waiting_pack' }, { unit_id: 'c', stage: 'delivered' }, { unit_id: 'd', stage: 'waiting_pack' }],
      new Set(['b']), '2026-12-20')
    expect(p.steps.length).toBe(7)
    expect(p.step).toBe(0)
    expect(p.summary).toBe('1 neo chờ CO · 1 chờ đóng hàng · 1 đã giao · 1 chưa điều xe')
    expect(p).toMatchObject({ tone: 'late', label: 'Trễ 1 ngày: chưa điều xe', late: 1 })
  })
  it('normal booking: 5 steps, days left, done', () => {
    const p = bookingProgress(at('2026-12-22'), [u('a', 'Confirmed', '51C', 'A')], [], new Set(), '2026-12-20')
    expect(p).toMatchObject({ step: 2, label: 'Còn 2 ngày', tone: 'ok' })
    expect(p.steps.length).toBe(5)
    expect(bookingProgress(at('2026-12-18'), [u('a', 'Delivered'), u('b', 'Cancelled')], [], new Set(), '2026-12-20'))
      .toMatchObject({ step: 5, label: 'Đã giao', tone: 'done' })
    expect(bookingProgress(at('2026-12-20'), [u('a', 'New')], [], new Set(), '2026-12-20').label).toBe('Làm hàng hôm nay')
  })
})
