import { describe, expect, it } from 'vitest'
import { inNext7Days, isOverdue, remindAfterDeadlineChange, remindAtFrom, tabOf } from './reminders'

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
  it('"Sắp tới (7 ngày)" = from tomorrow to the end of the 7th Vietnam day', () => {
    const d = '2026-12-31T08:00:00+07:00'
    expect(inNext7Days(r(d, '2026-12-17T23:59:00+07:00'), NOW)).toBe(false) // still today
    expect(inNext7Days(r(d, '2026-12-18T00:00:00+07:00'), NOW)).toBe(true)
    expect(inNext7Days(r(d, '2026-12-24T23:59:00+07:00'), NOW)).toBe(true)
    expect(inNext7Days(r(d, '2026-12-25T00:00:00+07:00'), NOW)).toBe(false)
    expect(inNext7Days(r(d, '2026-12-20T08:00:00+07:00', 'done'), NOW)).toBe(false)
  })
  it('Vietnam day boundary at 00:00 +07 (17:00 UTC), whatever the device time zone', () => {
    const late = Date.parse('2026-12-17T23:30:00+07:00') // 16:30 UTC, still 17/12 in Vietnam
    expect(tabOf(r('2026-12-19T08:00:00+07:00', '2026-12-17T23:45:00+07:00'), late)).toBe('today')
    expect(tabOf(r('2026-12-19T08:00:00+07:00', '2026-12-18T00:15:00+07:00'), late)).toBe('tomorrow')
    const afterMidnight = Date.parse('2026-12-18T00:30:00+07:00') // 17:30 UTC on 17/12, already 18/12 in Vietnam
    expect(tabOf(r('2026-12-19T08:00:00+07:00', '2026-12-18T09:00:00+07:00'), afterMidnight)).toBe('today')
  })
  it('deadline moved from the booking: relative reminder follows, snoozed / hand-picked time is kept', () => {
    const due = '2026-12-20T08:00:00.000Z', newDue = '2026-12-21T08:00:00.000Z'
    expect(remindAfterDeadlineChange({ due_at: due, remind_at: '2026-12-20T06:00:00.000Z', remind_before_min: 120 }, newDue)).toBe('2026-12-21T06:00:00.000Z')
    expect(remindAfterDeadlineChange({ due_at: due, remind_at: '2026-12-19T01:00:00.000Z', remind_before_min: 120 }, newDue)).toBe('2026-12-19T01:00:00.000Z')
    // kept time would be after an earlier new deadline: fall back to "nhắc trước"
    expect(remindAfterDeadlineChange({ due_at: due, remind_at: '2026-12-20T07:00:00.000Z', remind_before_min: 120 }, '2026-12-19T08:00:00.000Z')).toBe('2026-12-19T06:00:00.000Z')
  })
  it('old reminder without deadline: own tab, never overdue', () => {
    const old = { status: 'open' as const, due_at: null, remind_at: null }
    expect(tabOf(old, NOW)).toBe('nodeadline')
    expect(isOverdue(old, NOW)).toBe(false)
    expect(inNext7Days(old, NOW)).toBe(false)
    expect(tabOf({ ...old, status: 'done' }, NOW)).toBe('done')
  })
})
