// Xem khi mất mạng (Dang 21/12, phương án 1: chỉ xem). Service worker giữ bản sao các lần đọc dữ liệu
// (vite.config.ts: NetworkFirst, cache "la-data"); khi có mạng, app tự tải sẵn các booking đang làm mỗi 15 phút
// để lúc mất mạng vẫn mở được. KHÔNG lưu giá mua / lãi / lịch sử thay đổi. Đăng xuất là xoá hết.
import { listBookings, getBooking, type BookingListRow } from './bookings'
import { loadBookingBrotex } from './brotex'
import { loadDrivers } from './drivers'
import { loadMaster } from './master'
import { loadBookingReminders } from './reminders'
import { loadProgress } from '../components/BookingProgress'

// Tên cache 'la-data' và khoá 'la-offline-at' cũng được xoá khi đăng xuất (src/lib/auth.tsx)
/** Bảng được giữ bản sao trên máy. Không có: unit_buy_prices, supplier_rates, customer_quotes, audit_logs, export_history… */
export const OFFLINE_TABLES = ['bookings', 'booking_units', 'reminders', 'brotex_containers_v', 'unit_trips', 'drivers', 'customers',
  'suppliers', 'locations', 'organization_members', 'organizations', 'profiles', 'notifications', 'quarantine_lots', 'port_fees']
const WARM_AT = 'la-offline-at'
export const WARM_EVERY_MS = 15 * 60e3
const MAX_DETAIL = 40

/** Lần cuối dữ liệu được tải sẵn (ISO) */
export const offlineAt = () => localStorage.getItem(WARM_AT)

/** Booking cần mở được khi mất mạng: chưa xong, hoặc giao trong 14 ngày qua */
export function warmPick(rows: Pick<BookingListRow, 'id' | 'status' | 'transport_at'>[], now = Date.now()): string[] {
  const since = now - 14 * 864e5
  return rows.filter((b) => b.status !== 'Cancelled'
    && (!['Delivered', 'Completed'].includes(b.status) || !b.transport_at || Date.parse(b.transport_at) >= since))
    .slice(0, MAX_DETAIL).map((b) => b.id)
}

let running = false
/** Tải sẵn (cùng câu hỏi như các trang) để service worker giữ bản sao. Bỏ qua nếu vừa tải < 15 phút. */
export async function warmOffline(orgId: string, force = false): Promise<void> {
  const last = Date.parse(offlineAt() ?? '')
  if (running || !navigator.onLine || !('caches' in window) || (!force && Date.now() - last < WARM_EVERY_MS)) return
  running = true
  try {
    const { rows } = await listBookings(orgId, { search: '', status: '', transportType: '', from: '', to: '', customer: '', vehicleType: '', supplier: '', anchor: '' }, 0)
    await Promise.all([loadDrivers(orgId), loadMaster(orgId, 'customer'), loadMaster(orgId, 'location'), loadMaster(orgId, 'supplier'),
      loadProgress(orgId, rows)].map((p) => p.catch(() => null)))
    for (const id of warmPick(rows)) {
      await Promise.all([getBooking(id), loadBookingBrotex(id), loadBookingReminders(id)].map((p) => p.catch(() => null)))
    }
    localStorage.setItem(WARM_AT, new Date().toISOString())
  } catch { /* lần sau thử lại */ } finally { running = false }
}

