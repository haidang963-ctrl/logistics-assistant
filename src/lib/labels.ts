import type { BookingStatus, MemberRole, TransportType } from './database.types'

export const STATUSES: BookingStatus[] = [
  'New', 'Pending', 'Confirmed', 'Dispatched', 'In Transit', 'Delivered', 'Completed', 'Cancelled',
]
export const STATUS_LABEL: Record<BookingStatus, string> = {
  New: 'Mới',
  Pending: 'Chờ xử lý',
  Confirmed: 'Đã xác nhận',
  Dispatched: 'Đã điều xe',
  'In Transit': 'Đang vận chuyển',
  Delivered: 'Đã giao',
  Completed: 'Hoàn tất',
  Cancelled: 'Đã huỷ',
}
/** Bookings that still need work */
/** Không còn chạy: đã giao, xong hẳn, huỷ (Dang 23/12: ô Current đếm đúng nhóm Đang chạy như laptop) */
export const CLOSED_STATUSES: BookingStatus[] = ['Delivered', 'Completed', 'Cancelled']

export const TRANSPORT_TYPES: TransportType[] = ['Import', 'Export', 'Domestic']
export const TRANSPORT_LABEL: Record<TransportType, string> = {
  Import: 'Nhập khẩu',
  Export: 'Xuất khẩu',
  Domestic: 'Nội địa',
  Other: 'Khác',
}
/** Loại hình của booking; "Khác" thì hiện chữ gõ tay (migration 0021) */
export const typeLabel = (b: { transport_type: TransportType; transport_type_other?: string | null }) =>
  (b.transport_type === 'Other' && b.transport_type_other?.trim()) || TRANSPORT_LABEL[b.transport_type] || b.transport_type
export const ROLE_LABEL: Record<MemberRole, string> = {
  owner: 'Chủ sở hữu',
  admin: 'Quản trị',
  staff: 'Nhân viên',
  viewer: 'Chỉ xem',
}

/** Labels used in the booking history */
export const FIELD_LABEL: Record<string, string> = {
  booking_code: 'Mã shipment',
  booking_date: 'Ngày shipment',
  transport_type: 'Loại vận chuyển',
  customer_name: 'Khách hàng',
  pickup_location: 'Điểm lấy hàng',
  delivery_location: 'Điểm giao hàng',
  transport_at: 'Thời gian vận chuyển',
  vehicle_type: 'Loại xe/container',
  unit_count: 'Số lượng xe/container',
  supplier_name: 'Nhà vận tải',
  status: 'Trạng thái',
  special_instructions: 'Ghi chú',
  internal_notes: 'Ghi chú nội bộ',
  driver_name: 'Tài xế',
  driver_phone: 'SĐT tài xế',
  truck_plate: 'Biển số xe',
  trailer_plate: 'Biển số rơ moóc',
  container_no: 'Số container',
  seal_no: 'Số seal',
  pickup_at: 'Giờ lấy hàng',
  delivery_at: 'Giờ giao hàng',
  notes: 'Ghi chú',
  // Brotex (0005)
  cont_stage: 'Trạng thái container',
  packed_at: 'Ngày giờ đóng hàng',
  delivered_at: 'Ngày giờ giao hàng',
  // Gói 2A (0007)
  cutoff_at: 'Giao hàng trước cut-off',
  empty_return_at: 'Hạn trả rỗng',
  order_expiry_at: 'Hết hạn lệnh / miễn phí neo',
  // Gói 1 (0006)
  packing_area: 'Khu vực đóng hàng',
  inspection: 'Kiểm hoá',
  // Màn hình booking laptop (0021)
  starred: 'Dấu sao',
  need_co: 'Xin CO',
  need_quarantine: 'Kiểm dịch',
  transport_type_other: 'Loại hình (gõ tay)',
  sell_price: 'Giá bán',
}
