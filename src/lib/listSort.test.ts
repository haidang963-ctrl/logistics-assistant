import { expect, it } from 'vitest'
import type { BookingListRow } from './bookings'
import { parseSort, sortParam, sortShipments } from './listSort'

const row = (booking_code: string, customer_name: string, pickup_location: string | null, pack: string | null) =>
  ({ booking_code, customer_name, pickup_location, delivery_location: null, transport_at: pack, booking_units: [{ pickup_at: pack, status: 'New' }] }) as unknown as BookingListRow
const rows = [row('HD2612-010', 'LIBIDA', 'KHO B', null), row('HD2612-009', 'ĐẠI A', null, '2026-12-30T02:00:00Z'), row('HD2612-002', 'GLORY', 'CẢNG A', '2026-12-28T02:00:00Z')]
const by = (s: string) => sortShipments(rows, parseSort(s)).map((r) => r.booking_code.slice(-3))

it('xếp shipment theo khách, tuyến, ngày đóng, mã; trống luôn ở cuối', () => {
  expect(by('khach')).toEqual(['009', '002', '010'])
  expect(by('-khach')).toEqual(['010', '002', '009'])
  expect(by('dong')).toEqual(['002', '009', '010'])
  expect(by('-dong')).toEqual(['009', '002', '010'])
  expect(by('tuyen')).toEqual(['002', '010', '009'])
  expect(by('ma')).toEqual(['002', '009', '010'])
  expect(by('')).toEqual(['010', '009', '002'])
  expect([sortParam('dong', true), sortParam('dong', null), parseSort('bậy')]).toEqual(['-dong', '', null])
})
