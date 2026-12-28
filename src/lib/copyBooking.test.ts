import { describe, expect, it } from 'vitest'
import { copyDraft } from './copyBooking'
import { vnToday } from './time'
import type { Booking } from './bookings'

const b = {
  id: 'b1', booking_code: 'HD2612-019', booking_date: '2026-12-01', customer_name: 'GLORY', packing_area: 'Khu B', pickup_location: 'Tây Ninh', delivery_location: 'Cát Lái',
  transport_type: 'Export', transport_type_other: null, supplier_name: 'NVT A', special_instructions: 'Hàng dễ vỡ', internal_notes: 'giá riêng', vehicle_type: '40HC', unit_count: 3,
  transport_at: '2026-12-02T01:00:00Z', cutoff_at: '2026-12-03T10:00:00Z', status: 'Delivered',
} as unknown as Booking

describe('nhân bản shipment', () => {
  it('chép khách, tuyến, loại hình, NVT, ghi chú; ngày booking hôm nay; bỏ ghi chú nội bộ', () => {
    const d = copyDraft(b, [])
    expect(d.head).toMatchObject({ customer_name: 'GLORY', packing_area: 'Khu B', pickup_location: 'Tây Ninh', delivery_location: 'Cát Lái', transport_type: 'Export',
      supplier_name: 'NVT A', note: 'Hàng dễ vỡ', internal_notes: '', booking_date: vnToday() })
    expect(d.from).toBe('HD2612-019')
  })
  it('chỉ chép loại xe của xe chưa huỷ, không chép ngày, cont, tài xế', () => {
    const d = copyDraft(b, [{ status: 'Delivered', vehicle_type: '40HC' }, { status: 'Cancelled', vehicle_type: '20DC' }, { status: 'New', vehicle_type: '' }])
    expect(d.units.map((u) => u.vehicle_type)).toEqual(['40HC', '40HC'])
    for (const u of d.units) {
      expect([u.pickup_at, u.delivery_at, u.packed_at, u.delivered_at, u.cutoff_at, u.empty_return_at, u.order_expiry_at]).toEqual([null, null, null, null, null, null, null])
      expect([u.container_no, u.seal_no, u.driver.name, u.del.name, u.notes]).toEqual(['', '', '', '', ''])
      expect(u.need_co).toBeUndefined()
    }
  })
  it('mọi xe đã huỷ: một thẻ xe trống; chưa có xe: theo số xe của shipment', () => {
    expect(copyDraft(b, [{ status: 'Cancelled', vehicle_type: '20DC' }]).units).toHaveLength(1)
    expect(copyDraft(b, []).units).toHaveLength(3)
  })
})
