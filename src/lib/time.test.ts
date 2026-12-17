import { describe, expect, it } from 'vitest'
import { addDays, fmtDate, fmtDateTime, fromLocalInput, toLocalInput, vnDayStart } from './time'

describe('Vietnam time helpers (store UTC, show Asia/Ho_Chi_Minh)', () => {
  it('converts a datetime-local value in Vietnam time to UTC and back', () => {
    const iso = fromLocalInput('2026-12-18T08:00')
    expect(iso).toBe('2026-12-18T01:00:00.000Z')
    expect(toLocalInput(iso)).toBe('2026-12-18T08:00')
  })
  it('handles times that cross midnight UTC', () => {
    expect(fromLocalInput('2026-12-18T03:30')).toBe('2026-12-17T20:30:00.000Z')
    expect(vnDayStart('2026-12-18')).toBe('2026-12-17T17:00:00.000Z')
  })
  it('formats for display in Vietnam time', () => {
    expect(fmtDateTime('2026-12-17T20:30:00Z')).toMatch(/03:30.*18\/12\/2026|18\/12\/2026.*03:30/)
    expect(fmtDate('2026-12-18')).toBe('18/12/2026')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(fromLocalInput('')).toBeNull()
  })
})
