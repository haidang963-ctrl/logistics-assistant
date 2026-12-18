import { describe, expect, it } from 'vitest'
import { BOOKING_HEADER, UNIT_HEADER, buildBookingSheets } from './bookingExcel'
import type { BookingListRow } from './bookings'

const b = (id: string, code: string, extra: Partial<BookingListRow> = {}) => ({
  id, booking_code: code, booking_date: '2026-12-18', transport_type: 'Domestic', customer_name: 'KH',
  pickup_location: 'A', delivery_location: 'B', transport_at: '2026-12-18T01:00:00Z', unit_count: 2,
  vehicle_type: "40'", supplier_name: 'NVT', status: 'Confirmed', special_instructions: null,
  internal_notes: 'BÍ MẬT', booking_units: [{ status: 'Delivered' }, { status: 'Confirmed' }], ...extra,
}) as unknown as BookingListRow

describe('buildBookingSheets', () => {
  it('keeps list order, hides internal notes, converts time to VN', () => {
    const s = buildBookingSheets([b('2', 'BK-2'), b('1', 'BK-1')], [
      { booking_id: '1', seq: 1, vehicle_type: "40'", container_no: 'C1', seal_no: null, driver_name: null, driver_phone: null,
        truck_plate: null, trailer_plate: null, pickup_at: null, delivery_at: null, status: 'Confirmed', notes: null },
      { booking_id: '2', seq: 2, vehicle_type: null, container_no: 'C2', seal_no: null, driver_name: null, driver_phone: null,
        truck_plate: null, trailer_plate: null, pickup_at: null, delivery_at: null, status: 'Confirmed', notes: null },
      { booking_id: 'x', seq: 1, vehicle_type: null, container_no: 'OTHER', seal_no: null, driver_name: null, driver_phone: null,
        truck_plate: null, trailer_plate: null, pickup_at: null, delivery_at: null, status: 'Confirmed', notes: null },
    ] as never)
    expect(s.main[0]).toEqual(BOOKING_HEADER)
    expect(s.units[0]).toEqual(UNIT_HEADER)
    expect(s.main.map((r) => r[0])).toEqual(['Mã booking', 'BK-2', 'BK-1'])
    expect(s.main[1][4]).toBe('A → B')
    expect(s.main[1][5]).toBe('18/12/2026 08:00')
    expect(s.main[1][6]).toBe("2 × 40'")
    expect(JSON.stringify(s)).not.toContain('BÍ MẬT')
    expect(s.units.slice(1).map((r) => r[3])).toEqual(['C2', 'C1'])
  })
})
