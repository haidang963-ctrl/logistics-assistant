import { describe, expect, it } from 'vitest'
import { addMonths, groupByDay, matchReminder, reminderEvents, shiftDate, sortDay, vehicleEvents, viewDays, viewTitle, vnDayOf, weekStart, weekdayIndex } from './calendar'
import type { ReminderItem } from './reminders'

const rem = (id: string, due: string | null, extra: Partial<ReminderItem> = {}) => ({
  id, due_at: due, remind_at: due, status: 'open', kind: 'cutoff', title: id, assigned_to: null, created_by: 'me', customer_id: null,
  bookings: null, booking_units: null, customers: null, ...extra,
}) as unknown as ReminderItem

describe('calendar days (Vietnam, weeks start Monday)', () => {
  it('weekday and week start', () => {
    expect(weekdayIndex('2026-12-21')).toBe(0) // Monday
    expect(weekdayIndex('2026-12-20')).toBe(6) // Sunday
    expect(weekStart('2026-12-20')).toBe('2026-12-14')
    expect(weekStart('2027-01-01')).toBe('2026-12-28') // across the year
  })
  it('month grid covers whole weeks', () => {
    const dec = viewDays('month', '2026-12-19')
    expect(dec[0]).toBe('2026-11-30')
    expect(dec.at(-1)).toBe('2027-01-03')
    expect(dec.length).toBe(35)
    const feb = viewDays('month', '2027-02-10') // 1 Feb 2027 is a Monday, 28 Feb a Sunday
    expect(feb[0]).toBe('2027-02-01')
    expect(feb.length).toBe(28)
    expect(viewDays('month', '2026-08-01').length).toBe(42) // 6 weeks
  })
  it('moves by month / year, clamping the day', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15')
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15')
    expect(shiftDate('week', '2026-12-30', 1)).toBe('2027-01-06')
    expect(shiftDate('day', '2026-12-31', 1)).toBe('2027-01-01')
  })
  it('titles', () => {
    expect(viewTitle('month', '2026-12-19')).toBe('Tháng 12/2026')
    expect(viewTitle('week', '2026-12-19')).toBe('14/12 – 20/12/2026')
    expect(viewTitle('day', '2026-12-19')).toBe('Thứ Bảy 19/12/2026')
  })
  it('23:30 and 00:30 fall on the right Vietnam day', () => {
    expect(vnDayOf('2026-12-18T16:30:00Z')).toBe('2026-12-18') // 23:30 VN
    expect(vnDayOf('2026-12-18T17:30:00Z')).toBe('2026-12-19') // 00:30 VN next day
  })
})

describe('calendar events', () => {
  const now = Date.parse('2026-12-19T03:00:00Z')
  it('reminders by Deadline, overdue first, then time', () => {
    const ev = reminderEvents([rem('late', '2026-12-19T01:00:00Z'), rem('a', '2026-12-19T00:30:00Z'), rem('b', '2026-12-19T10:00:00Z'), rem('none', null)], now)
    expect(ev.length).toBe(3) // no deadline = not on the calendar
    const day = groupByDay(ev).get('2026-12-19')!.map((e) => e.key)
    expect(day).toEqual(['r-a', 'r-late', 'r-b']) // a (07:30) and late (08:00) both overdue at 10:00 VN
    const v = vehicleEvents([{ unitId: 'u1', kind: 'pickup', at: '2026-12-19T00:30:00Z', bookingId: 'b1', bookingCode: 'BK1', customerName: 'K',
      customerId: null, seq: 2, unitTotal: 3, containerNo: 'C1', truckPlate: null }])
    expect(v[0].type === 'vehicle' && v[0].title).toBe('Lấy hàng · BK1 · Xe 2/3')
    const mixed = sortDay([...v, ...reminderEvents([rem('x', '2026-12-19T00:30:00Z')], 0)]).map((e) => e.key)
    expect(mixed).toEqual(['r-x', 'v-pickup-u1']) // same time: reminder before vehicle
  })
  it('filters like the Nhắc việc page', () => {
    const f = { who: 'me', me: 'me', kind: '', customer: '' }
    expect(matchReminder(rem('a', 'x'), f)).toBe(true)
    expect(matchReminder(rem('a', 'x', { assigned_to: 'other' }), f)).toBe(false)
    expect(matchReminder(rem('a', 'x', { assigned_to: 'other' }), { ...f, who: 'all' })).toBe(true)
    expect(matchReminder(rem('a', 'x'), { ...f, kind: 'book_truck' })).toBe(false)
  })
})
