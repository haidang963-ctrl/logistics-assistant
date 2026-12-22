import { describe, expect, it } from 'vitest'
import { autoBookingStatus, progressText, statusCounts, statusMismatch, unitProgress } from './status'
import { groupBookings } from './bookings'

const u = (...s: string[]) => s.map((status) => ({ status }))

describe('unit progress', () => {
  it('no units', () => {
    expect(unitProgress([]).stage).toBeNull()
    expect(progressText(unitProgress([]))).toBe('')
    expect(statusMismatch('New', [])).toBeNull()
  })
  it('stage is the least advanced active unit, cancelled units ignored', () => {
    const p = unitProgress(u('Delivered', 'In Transit', 'Cancelled'))
    expect(p).toEqual({ total: 3, active: 2, cancelled: 1, delivered: 1, stage: 'In Transit' })
    expect(progressText(p)).toBe('1/2 xe đã giao · 1 xe huỷ')
  })
  it('all cancelled', () => {
    expect(unitProgress(u('Cancelled', 'Cancelled')).stage).toBe('Cancelled')
    expect(progressText(unitProgress(u('Cancelled', 'Cancelled')))).toBe('2/2 xe đã huỷ')
  })
  it('counts per status in flow order', () => {
    expect(statusCounts(u('Delivered', 'New', 'Delivered', 'Cancelled'))).toEqual([['New', 1], ['Delivered', 2], ['Cancelled', 1]])
  })
})

describe('booking vs unit status', () => {
  it('agreeing statuses give no note', () => {
    expect(statusMismatch('In Transit', u('In Transit', 'In Transit'))).toBeNull()
    expect(statusMismatch('Delivered', u('Delivered', 'Completed'))).toBeNull()
    expect(statusMismatch('Completed', u('Delivered', 'Cancelled'))).toBeNull()
    expect(statusMismatch('Cancelled', u('Cancelled'))).toBeNull()
    // Booking ahead of a slow unit is normal operation: units show their own badges
    expect(statusMismatch('In Transit', u('Delivered', 'Dispatched'))).toBeNull()
  })
  it('booking delivered/completed but a unit is not', () => {
    const n = statusMismatch('Completed', u('Delivered', 'In Transit'))
    expect(n?.level).toBe('warn')
    expect(n?.text).toContain('còn 1 xe chưa giao')
    expect(n?.suggest).toBe('In Transit')
  })
  it('all units delivered while booking is still open', () => {
    const n = statusMismatch('Dispatched', u('Delivered', 'Delivered'))
    expect(n).toMatchObject({ level: 'info', suggest: 'Delivered' })
  })
  it('cancelled booking with active units, and the reverse', () => {
    expect(statusMismatch('Cancelled', u('Dispatched'))).toMatchObject({ level: 'warn', suggest: null })
    expect(statusMismatch('Confirmed', u('Cancelled', 'Cancelled'))).toMatchObject({ level: 'warn', suggest: 'Cancelled' })
  })
  it('every unit further than the booking', () => {
    expect(statusMismatch('Confirmed', u('In Transit', 'Delivered'))).toMatchObject({ level: 'info', suggest: 'In Transit' })
  })
})

describe('autoBookingStatus (Dang 21/12: booking tự chạy theo xe)', () => {
  const u = (...s: string[]) => s.map((status) => ({ status }))
  it('all live units delivered → Delivered; already delivered → no change', () => {
    expect(autoBookingStatus('Confirmed', u('Delivered', 'Delivered'))).toBe('Delivered')
    expect(autoBookingStatus('Dispatched', u('Delivered', 'Cancelled'))).toBe('Delivered')
    expect(autoBookingStatus('Delivered', u('Delivered', 'Completed'))).toBeNull()
  })
  it('all units cancelled → Cancelled; booking cancelled by hand stays', () => {
    expect(autoBookingStatus('Confirmed', u('Cancelled', 'Cancelled'))).toBe('Cancelled')
    expect(autoBookingStatus('Cancelled', u('Dispatched'))).toBeNull()
  })
  it('delivered booking with a unit back on the road → stage of the slowest unit', () => {
    expect(autoBookingStatus('Completed', u('Delivered', 'In Transit'))).toBe('In Transit')
  })
  it('still on the road or no units → no change (Chưa giao stays Chưa giao)', () => {
    expect(autoBookingStatus('Confirmed', u('Dispatched', 'Delivered'))).toBeNull()
    expect(autoBookingStatus('New', [])).toBeNull()
  })
})

describe('nhóm booking (Dang 22/12)', () => {
  it('Đang chạy → Đã giao → Hủy chuyến, giữ thứ tự, bỏ nhóm trống', () => {
    const g = groupBookings([
      { id: 1, status: 'Delivered' }, { id: 2, status: 'New' }, { id: 3, status: 'Cancelled' },
      { id: 4, status: 'In Transit' }, { id: 5, status: 'Completed' },
    ])
    expect(g.map((x) => [x.key, x.rows.map((r) => r.id)])).toEqual([['run', [2, 4]], ['done', [1, 5]], ['cancel', [3]]])
    expect(groupBookings([{ status: 'New' }]).map((x) => x.key)).toEqual(['run'])
  })
})
