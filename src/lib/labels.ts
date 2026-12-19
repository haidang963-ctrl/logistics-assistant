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
export const CLOSED_STATUSES: BookingStatus[] = ['Completed', 'Cancelled']

export const TRANSPORT_TYPES: TransportType[] = ['Import', 'Export', 'Domestic']
export const TRANSPORT_LABEL: Record<TransportType, string> = {
  Import: 'Nhập khẩu',
  Export: 'Xuất khẩu',
  Domestic: 'Nội địa',
}
export const ROLE_LABEL: Record<MemberRole, string> = {
  owner: 'Chủ sở hữu',
  admin: 'Quản trị',
  staff: 'Nhân viên',
  viewer: 'Chỉ xem',
}

/** Labels used in the booking history */
export const FIELD_LABEL: Record<string, string> = {
  booking_code: 'Mã booking',
  booking_date: 'Ngày booking',
  transport_type: 'Loại vận chuyển',
  customer_name: 'Khách hàng',
  pickup_location: 'Điểm lấy hàng',
  delivery_location: 'Điểm giao hàng',
  transport_at: 'Thời gian vận chuyển',
  vehicle_type: 'Loại xe/container',
  unit_count: 'Số lượng xe/container',
  supplier_name: 'Nhà vận tải',
  status: 'Trạng thái',
  special_instructions: 'Yêu cầu đặc biệt',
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
}
