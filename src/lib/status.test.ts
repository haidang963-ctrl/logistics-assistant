import { describe, expect, it } from 'vitest'
import { progressText, statusCounts, statusMismatch, unitProgress } from './status'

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
