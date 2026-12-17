import { describe, expect, it } from 'vitest'
import { maskDate, maskTime } from './DateTimeInputs'

function type(mask: (r: string, p: string) => string, keys: string): string {
  let v = ''
  for (const k of keys) v = mask(v + k, v)
  return v
}

describe('typing masks', () => {
  it('formats digits as DD/MM/YYYY while typing', () => {
    expect(type(maskDate, '17122026')).toBe('17/12/2026')
    expect(type(maskDate, '0102202')).toBe('01/02/202')
  })
  it('keeps text when the user types separators', () => {
    expect(type(maskDate, '1/2/2026')).toBe('1/2/2026')
    expect(type(maskDate, '17/12/2026')).toBe('17/12/2026')
  })
  it('formats 24h time', () => {
    expect(type(maskTime, '2300')).toBe('23:00')
    expect(type(maskTime, '8:05')).toBe('8:05')
    expect(type(maskTime, '23:59')).toBe('23:59')
  })
  it('lets the user delete', () => {
    expect(maskDate('17/1', '17/12')).toBe('17/1')
  })
})
