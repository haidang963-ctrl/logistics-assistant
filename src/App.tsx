import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout, { More } from './components/Layout'
import { useWide } from './lib/hooks'
import { Loading } from './components/ui'
import { useAuth } from './lib/auth'
import { isConfigured, supabase } from './lib/supabase'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import BookingBoard from './pages/BookingBoard'
import BookingList from './pages/BookingList'
import Dispatch from './pages/Dispatch'
import Quotations from './pages/Quotations'
import DataBackup, { Backup } from './pages/DataBackup'
import Reminders from './pages/Reminders'
import Calendar from './pages/Calendar'
import Reports from './pages/Reports'
import Admin from './pages/Admin'
import QuotePrint from './pages/QuotePrint'
import { AuthLinkPassword } from './components/PasswordDialog'
import MobileBooking from './pages/MobileBooking'
import Quarantine from './pages/Quarantine'
import PortFees from './pages/PortFees'
import ComboLayer from './components/ComboLayer'

/** Laptop (Dang 22/12): một màn hình cho Tổng quan, danh sách, chi tiết, New Booking và Sửa booking (BookingBoard).
 *  Điện thoại (Dang 23/12): Tổng quan, danh sách, và MobileBooking cho chi tiết / New / Sửa, dùng chung phần lưu với laptop.
 *  Cùng một component ở mọi route nên mở / đóng booking không tải lại bảng. */
function Home() {
  const wide = useWide()
  const { pathname } = useLocation()
  if (wide) return <BookingBoard />
  if (pathname === '/') return <Dashboard />
  return /^\/bookings\/?$/.test(pathname) ? <BookingList /> : <MobileBooking />
}

export default function App() {
  const { session, org, loading, error } = useAuth()

  if (!isConfigured)
    return (
      <div className="center-box card">
        <h2>Chưa cấu hình</h2>
        <p>Cần đặt <code>VITE_SUPABASE_URL</code> và <code>VITE_SUPABASE_ANON_KEY</code> (xem <code>.env.example</code>).</p>
      </div>
    )
  if (loading) return <div className="center-box"><Loading /></div>
  if (!session) return <Login />
  if (!org)
    return (
      <div className="center-box card">
        <AuthLinkPassword />
        <h2>Chưa được cấp quyền</h2>
        <p>{error || 'Tài khoản của bạn chưa được thêm vào tổ chức nào, hoặc đang bị tạm khoá. Hãy liên hệ quản trị viên.'}</p>
        <button className="btn" onClick={() => supabase.auth.signOut()}>Đăng xuất</button>
      </div>
    )

  return (
    <>
    <AuthLinkPassword />
    <ComboLayer />
    <Routes>
      <Route path="/print/quote/:id" element={<QuotePrint />} />
      <Route path="*" element={<AppShell />} />
    </Routes>
    </>
  )
}

function AppShell() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/bookings/:id?" element={<Home />} />
        <Route path="/bookings/new" element={<Home />} />
        <Route path="/bookings/:id/edit" element={<Home />} />
        <Route path="/dispatch" element={<Dispatch />} />
        <Route path="/reminders" element={<Reminders />} />
        <Route path="/more" element={<More />} />
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/kiem-dich" element={<Quarantine />} />
        <Route path="/phi-cang" element={<PortFees />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/quotations" element={<Quotations />} />
        <Route path="/data" element={<DataBackup />} />
        <Route path="/backup" element={<Backup />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}
