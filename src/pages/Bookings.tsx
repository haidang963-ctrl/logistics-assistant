// Trang Booking (Dang 22/12, mock /mnt/project-files/mock-mobile/booking-chia-doi.html):
// laptop = chia đôi: danh sách gọn bên trái, chi tiết booking đang chọn bên phải (đổi booking không phải quay lại);
// địa chỉ /bookings/:id giữ booking đang chọn nên tải lại / Back vẫn đúng. iPhone giữ như cũ: danh sách → trang chi tiết.
import { useParams } from 'react-router-dom'
import { EmptyState } from '../components/ui'
import { useWide } from '../lib/hooks'
import BookingDetail from './BookingDetail'
import BookingList from './BookingList'

export default function Bookings() {
  const { id } = useParams()
  const wide = useWide()
  if (!wide) return id ? <BookingDetail /> : <BookingList />
  return (
    <div className="bk-split">
      <div className="bk-split-left"><BookingList split={{ selectedId: id ?? null }} /></div>
      <div className="bk-split-right">
        {id ? <BookingDetail key={id} /> : <EmptyState icon="list" title="Chọn một booking bên trái để xem chi tiết" />}
      </div>
    </div>
  )
}
