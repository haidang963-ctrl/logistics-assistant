// Xem khi mất mạng (Dang 21/12, phương án 1: chỉ xem). Service worker giữ bản sao các lần đọc dữ liệu
// (vite.config.ts: NetworkFirst, cache "la-data"); khi có mạng, app tự tải sẵn các booking đang làm mỗi 15 phút
// để lúc mất mạng vẫn mở được. Dang 28/12: lưu cả giá mua, báo giá, lãi; máy chủ chỉ trả giá mua cho người được xem.
// KHÔNG lưu lịch sử thay đổi. Đăng xuất là xoá hết.
import { loadOrg } from './auth'
import { supabase } from './supabase'
import { listBookings, getBooking, loadTripSuppliers, loadUnitWords, type BookingListRow } from './bookings'
import { anchoredBookingIds, loadBookingBrotex, orgHasBrotex } from './brotex'
import { loadDrivers } from './drivers'
import { loadAllMaster } from './master'
import { loadBookingReminders, loadMembers, loadOpenReminders, loadRemindersWide } from './reminders'
import { loadVehicleTimes } from './calendar'
import { loadQuarantineWide } from './quarantine'
import { loadBrotexConts, loadReportReminders, loadReportUnits } from './reports'
import { rememberMonth, spansOf } from './offlineData'
import { vnToday } from './time'
import { loadUnits } from './bookingExcel'
import { loadRates } from './rates'
import { loadPrintInfo, loadQuotes } from './quotes'
import { canSeeUnitBuyPrices, listKnownRoutes, loadUnitBuyPrices } from './pricing'
import { loadUsedNames } from './usedNames'
import { loadBookingFees, loadPortDebt, loadPortFeesWide } from './portFees'
import { loadProgress } from '../components/BookingProgress'

// Tên cache 'la-data' và khoá 'la-offline-at-4' cũng được xoá khi đăng xuất (src/lib/auth.tsx)
/** Bảng được giữ bản sao trên máy. Không có: audit_logs, buy_price_viewers, export_history… */
export const OFFLINE_TABLES = ['bookings', 'booking_units', 'reminders', 'brotex_containers_v', 'unit_trips', 'drivers', 'customers',
  'suppliers', 'locations', 'vehicle_types', 'organization_members', 'organizations', 'profiles', 'notifications', 'quarantine_lots', 'port_fees',
  'supplier_rates', 'customer_quotes', 'customer_quote_lines', 'unit_buy_prices']
const WARM_AT = 'la-offline-at-4' // đổi tên khi cần mọi máy tải lại từ đầu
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
  // Lần mở đầu tiên service worker chưa nắm trang thì tải cũng không giữ được: chờ (Layout gọi lại khi có controllerchange)
  if (running || !navigator.onLine || !('caches' in window) || !navigator.serviceWorker?.controller || (!force && Date.now() - last < WARM_EVERY_MS)) return
  running = true
  try {
    const month = vnToday().slice(0, 7), s = spansOf(month)
    const { rows } = await listBookings(orgId, { search: '', status: '', transportType: '', from: '', to: '', customer: '', vehicleType: '', supplier: '', anchor: '' }, 0)
    const { data: { session } } = await supabase.auth.getSession()
    // Quyền trong tổ chức: thiếu thì tắt app mở lại lúc mất mạng sẽ không vào được
    if (session) await loadOrg(session.user.id)
    await Promise.all([loadDrivers(orgId), loadAllMaster(orgId),
      loadProgress(orgId, rows), loadUnits(rows.map((b) => b.id)), loadUnitWords(orgId), loadTripSuppliers(orgId), anchoredBookingIds(orgId), orgHasBrotex(orgId),
      // Các trang khác (Dang 28/12): mỗi trang một câu rộng, lúc mất mạng lọc trên máy (offlineData.ts)
      loadPortFeesWide(orgId, s.month13), loadPortDebt(orgId), loadQuarantineWide(orgId, s.month13),
      loadRates(orgId), loadQuotes(orgId), loadPrintInfo(orgId), listKnownRoutes(orgId, 'x'), canSeeUnitBuyPrices(orgId),
      loadUsedNames(orgId), loadMembers(orgId), loadOpenReminders(orgId), loadRemindersWide(orgId, s.cal), loadVehicleTimes(orgId, s.cal.from, s.cal.to),
      loadReportUnits(orgId, s.report.from, s.report.to), loadReportReminders(orgId, s.report.from, s.report.to), loadBrotexConts(orgId, s.report.from, s.report.to)].map((p) => p.catch(() => null)))
    for (const id of warmPick(rows)) {
      await Promise.all([getBooking(id), loadBookingBrotex(id), loadBookingReminders(id), loadBookingFees(id), loadUnitBuyPrices(id)].map((p) => p.catch(() => null)))
    }
    rememberMonth(month)
    localStorage.setItem(WARM_AT, new Date().toISOString())
  } catch { /* lần sau thử lại */ } finally { running = false }
}

