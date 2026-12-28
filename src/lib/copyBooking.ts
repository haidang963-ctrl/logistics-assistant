// Dang 28/12: nút "Nhân bản" ở đầu shipment. Mở New shipment điền sẵn từ shipment đang xem; bấm Lưu mới tạo, mã mới tự cấp.
// Chép: khách, khu vực đóng hàng, tuyến, loại hình, nhà vận tải, ghi chú, loại xe + số xe (bỏ xe đã huỷ).
// Không chép: số cont, seal, tài xế, ngày giờ (dự kiến và thực tế), trạng thái, giá, phí cảng & cược, nhắc việc, lịch sử, ghi chú nội bộ.
import { blankHead, blankVals, headOf, type Head, type UnitVals } from './boardSave'
import type { Booking, BookingUnit } from './bookings'

export interface CopyDraft { head: Head; units: UnitVals[]; from: string }

export function copyDraft(b: Booking, units: Pick<BookingUnit, 'status' | 'vehicle_type'>[]): CopyDraft {
  const o = headOf(b)
  const head: Head = { ...blankHead(), customer_name: o.customer_name, packing_area: o.packing_area, pickup_location: o.pickup_location, delivery_location: o.delivery_location,
    transport_type: o.transport_type, transport_type_other: o.transport_type_other, supplier_name: o.supplier_name, note: o.note }
  const type = (t?: string | null) => (t || b.vehicle_type || '').trim()
  const live = units.filter((u) => u.status !== 'Cancelled')
  // Shipment cũ chưa nhập xe: theo số xe của shipment. Mọi xe đều đã huỷ: một thẻ xe trống cùng loại xe.
  const list = live.length ? live.map((u) => blankVals({ vehicle_type: type(u.vehicle_type) }))
    : Array.from({ length: units.length ? 1 : Math.min(20, Math.max(1, b.unit_count || 1)) }, () => blankVals({ vehicle_type: type() }))
  return { head, units: list, from: b.booking_code }
}
