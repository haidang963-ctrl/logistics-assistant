import { describe, expect, it } from 'vitest'
import {
  addDays, combineVn, fmtDate, fmtDateTime, fmtTime, fromLocalInput, parseTime, parseVnDate, splitVn, toLocalInput, vnDayStart,
} from './time'

describe('Vietnam time helpers (store UTC, show Asia/Ho_Chi_Minh)', () => {
  it('converts a Vietnam local value to UTC and back', () => {
    const iso = fromLocalInput('2026-12-18T08:00')
    expect(iso).toBe('2026-12-18T01:00:00.000Z')
    expect(toLocalInput(iso)).toBe('2026-12-18T08:00')
  })
  it('handles times that cross midnight UTC', () => {
    expect(fromLocalInput('2026-12-18T03:30')).toBe('2026-12-17T20:30:00.000Z')
    expect(vnDayStart('2026-12-18')).toBe('2026-12-17T17:00:00.000Z')
  })
  it('combines and splits date + time without timezone shift', () => {
    const iso = combineVn('2026-12-18', '06:15')
    expect(iso).toBe('2026-12-17T23:15:00.000Z')
    expect(splitVn(iso)).toEqual({ date: '2026-12-18', time: '06:15' })
    expect(combineVn('', '06:15')).toBeNull()
    expect(splitVn(null)).toEqual({ date: '', time: '' })
  })
})

describe('Display format is always DD/MM/YYYY and 24h HH:mm (not browser locale)', () => {
  it('formats timestamps in Vietnam time', () => {
    expect(fmtDateTime('2026-12-17T20:30:00Z')).toBe('18/12/2026 03:30')
    expect(fmtDateTime('2026-12-17T16:59:00Z')).toBe('17/12/2026 23:59')
    expect(fmtDateTime('2026-12-17T17:00:00Z')).toBe('18/12/2026 00:00')
    expect(fmtTime('2026-12-17T17:00:00Z')).toBe('00:00')
    expect(fmtTime('2026-12-17T08:05:00Z')).toBe('15:05')
    expect(fmtDate('2026-12-17T17:30:00Z')).toBe('18/12/2026')
  })
  it('formats plain dates without shifting them', () => {
    expect(fmtDate('2026-12-18')).toBe('18/12/2026')
    expect(fmtDate('2026-01-01')).toBe('01/01/2026')
    expect(fmtDate(null)).toBe('')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('Parsing typed dates and times', () => {
  it('parses DD/MM/YYYY variants', () => {
    expect(parseVnDate('17/12/2026')).toBe('2026-12-17')
    expect(parseVnDate('1/2/2026')).toBe('2026-02-01')
    expect(parseVnDate('17.12.2026')).toBe('2026-12-17')
    expect(parseVnDate('17122026')).toBe('2026-12-17')
    expect(parseVnDate('29/02/2028')).toBe('2028-02-29')
  })
  it('rejects invalid dates (no US month/day confusion)', () => {
    expect(parseVnDate('31/02/2026')).toBeNull()
    expect(parseVnDate('12/31/2026')).toBeNull()
    expect(parseVnDate('29/02/2026')).toBeNull()
    expect(parseVnDate('2026-12-17')).toBeNull()
    expect(parseVnDate('')).toBeNull()
  })
  it('parses 24h times', () => {
    expect(parseTime('8:05')).toBe('08:05')
    expect(parseTime('0805')).toBe('08:05')
    expect(parseTime('23:59')).toBe('23:59')
    expect(parseTime('8')).toBe('08:00')
    expect(parseTime('24:00')).toBeNull()
    expect(parseTime('12:60')).toBeNull()
    expect(parseTime('8 PM')).toBeNull()
  })
})
