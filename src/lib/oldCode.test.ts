import { expect, it } from 'vitest'
import { oldCodeToHd } from './bookings'

it('tìm bằng mã BK cũ', () => {
  expect(oldCodeToHd('BK-2612-0008')).toBe('HD2612-008')
  expect(oldCodeToHd('bk2612-1000')).toBe('HD2612-1000')
  expect(oldCodeToHd('HD2612-008')).toBe('HD2612-008')
  expect(oldCodeToHd('BROTEX')).toBe('BROTEX')
})
