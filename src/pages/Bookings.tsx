// Trang Booking (Dang 22/12, mock /mnt/project-files/mock-mobile/booking-chia-doi.html):
// laptop = chia đôi: danh sách gọn bên trái, chi tiết booking đang chọn bên phải (đổi booking không phải quay lại);
// địa chỉ /bookings/:id giữ booking đang chọn nên tải lại / Back vẫn đúng. iPhone giữ như cũ: danh sách → trang chi tiết.
import { useParams } from 'react-router-dom'
import { useWide } from '../lib/hooks'
import BookingDetail from './BookingDetail'
import BookingList from './BookingList'

export default function Bookings() {
  const { id } = useParams()
  const wide = useWide()
  if (!wide) return id ? <BookingDetail /> : <BookingList />
  // Dang 22/12: vào trang Booking = bảng đầy đủ toàn chiều ngang; bấm một booking mới chia đôi (danh sách gọn + chi tiết).
  // Cùng một BookingList ở cả hai chế độ nên không tải lại danh sách khi chuyển.
  return <BookingList split={id ? { selectedId: id, detail: <BookingDetail key={id} /> } : undefined} />
}
