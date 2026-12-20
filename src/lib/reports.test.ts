import { describe, expect, it } from 'vitest'
import { brotexBy, isLate, moneyBy, onTimeByKind, periodKey, periodLabel, volumeBy, type RUnit } from './reports'

const u = (id: string, b: string, day: string, extra: Partial<RUnit> = {}): RUnit => ({
  id, bookingId: b, bookingCode: b, day, customer: 'K1', supplier: 'N1', route: 'A → B', delivered: true, sell: null, buy: null, ...extra })

describe('report periods', () => {
  it('day / week (Monday) / month', () => {
    expect(periodKey('month', '2026-12-31')).toBe('2026-12')
    expect(periodKey('week', '2027-01-03')).toBe('2026-12-28')
    expect(periodLabel('week', '2026-12-28')).toBe('28/12 – 03/01/2027')
    expect(periodLabel('month', '2026-12')).toBe('12/2026')
  })
})

describe('report sums', () => {
  const units = [u('1', 'b1', '2026-12-01', { sell: 5, buy: 3 }), u('2', 'b1', '2026-12-02', { sell: 5, buy: null }),
    u('3', 'b2', '2027-01-05', { customer: 'K2', sell: 4, buy: 6 })]
  it('volume: distinct bookings, vehicles', () => {
    expect(volumeBy(units, (x) => periodKey('month', x.day), undefined, true).map((r) => [r.key, r.bookings, r.units]))
      .toEqual([['2026-12', 1, 2], ['2027-01', 1, 1]])
    expect(volumeBy(units, (x) => x.customer)[0]).toMatchObject({ key: 'K1', units: 2 })
  })
  it('money: only vehicles with both prices; missing counted; loss shown', () => {
    const m = moneyBy(units, (x) => x.customer)
    expect(m.find((r) => r.key === 'K1')).toMatchObject({ units: 2, sell: 5, buy: 3, profit: 2, missing: 1 })
    expect(m.find((r) => r.key === 'K2')).toMatchObject({ profit: -2, missing: 0 })
  })
  it('Brotex: average / longest anchor days per month', () => {
    const r = brotexBy([{ unitId: 'a', bookingCode: 'BK1', containerNo: 'C1', day: '2026-12-03', anchorDays: 2 },
      { unitId: 'b', bookingCode: 'BK2', containerNo: 'C2', day: '2026-12-09', anchorDays: 5 },
      { unitId: 'c', bookingCode: 'BK3', containerNo: 'C3', day: '2026-12-10', anchorDays: null }], 'month')
    expect(r).toEqual([{ key: '2026-12', label: '12/2026', conts: 3, avgDays: 3.5, maxDays: 5, longest: 'C2 (BK2)' }])
  })
  it('on time: late = done after Deadline or still open after it; cancelled left out', () => {
    const now = Date.parse('2026-12-20T00:00:00Z')
    expect(isLate({ kind: 'cutoff', status: 'done', due: '2026-12-10T03:00:00Z', completedAt: '2026-12-10T04:00:00Z' }, now)).toBe(true)
    expect(isLate({ kind: 'cutoff', status: 'done', due: '2026-12-10T03:00:00Z', completedAt: '2026-12-10T02:00:00Z' }, now)).toBe(false)
    const r = onTimeByKind([
      { kind: 'cutoff', status: 'open', due: '2026-12-10T03:00:00Z', completedAt: null },
      { kind: 'cutoff', status: 'done', due: '2026-12-11T03:00:00Z', completedAt: '2026-12-11T02:00:00Z' },
      { kind: 'cutoff', status: 'done', due: '2026-12-12T03:00:00Z', completedAt: '2026-12-12T01:00:00Z' },
      { kind: 'book_truck', status: 'open', due: '2026-12-25T03:00:00Z', completedAt: null },
      { kind: 'cutoff', status: 'cancelled', due: '2026-12-10T03:00:00Z', completedAt: null },
    ], now)
    expect(r.map((x) => [x.label, x.total, x.late, x.onTimePct])).toEqual([
      ['Đặt xe', 1, 0, 100], ['Giao hàng trước cut-off', 3, 1, 67], ['Tổng cộng', 4, 1, 75]])
    expect(onTimeByKind([], now)).toEqual([])
  })
})
