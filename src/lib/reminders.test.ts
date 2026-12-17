import { describe, expect, it } from 'vitest'
import { isOverdue, remindAtFrom, tabOf } from './reminders'

// 17/12/2026 10:00 in Vietnam
const NOW = Date.parse('2026-12-17T10:00:00+07:00')
const r = (due: string, remind: string, status: 'open' | 'done' | 'cancelled' = 'open') =>
  ({ status, due_at: new Date(due).toISOString(), remind_at: new Date(remind).toISOString() })

describe('reminder tabs (Vietnam days)', () => {
  it('overdue is computed from the deadline only', () => {
    expect(tabOf(r('2026-12-17T09:59:00+07:00', '2026-12-18T08:00:00+07:00'), NOW)).toBe('overdue')
    expect(isOverdue(r('2026-12-17T09:59:00+07:00', '2026-12-17T08:00:00+07:00', 'done'), NOW)).toBe(false)
  })
  it('today includes earlier reminder times still not handled', () => {
    expect(tabOf(r('2026-12-20T08:00:00+07:00', '2026-12-15T08:00:00+07:00'), NOW)).toBe('today')
    expect(tabOf(r('2026-12-20T08:00:00+07:00', '2026-12-17T23:59:00+07:00'), NOW)).toBe('today')
  })
  it('tomorrow / upcoming by reminder time, Vietnam midnight', () => {
    expect(tabOf(r('2026-12-20T08:00:00+07:00', '2026-12-18T00:00:00+07:00'), NOW)).toBe('tomorrow')
    expect(tabOf(r('2026-12-20T08:00:00+07:00', '2026-12-18T23:59:00+07:00'), NOW)).toBe('tomorrow')
    expect(tabOf(r('2026-12-20T08:00:00+07:00', '2026-12-19T00:00:00+07:00'), NOW)).toBe('upcoming')
  })
  it('closed reminders', () => {
    expect(tabOf(r('2026-12-01T08:00:00+07:00', '2026-12-01T08:00:00+07:00', 'done'), NOW)).toBe('done')
    expect(tabOf(r('2026-12-01T08:00:00+07:00', '2026-12-01T08:00:00+07:00', 'cancelled'), NOW)).toBe('cancelled')
  })
  it('reminder time = deadline minus "nhắc trước"', () => {
    expect(remindAtFrom('2026-12-18T01:00:00.000Z', 1440)).toBe('2026-12-17T01:00:00.000Z')
    expect(remindAtFrom('2026-12-18T01:00:00.000Z', 0)).toBe('2026-12-18T01:00:00.000Z')
  })
})
