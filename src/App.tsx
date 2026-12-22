import { Navigate, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom'
import Layout from './components/Layout'
import { useWide } from './lib/hooks'
import { Loading } from './components/ui'
import { useAuth } from './lib/auth'
import { isConfigured, supabase } from './lib/supabase'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import BookingBoard from './pages/BookingBoard'
import BookingDetail from './pages/BookingDetail'
import BookingList from './pages/BookingList'
import BookingForm from './pages/BookingForm'
import Dispatch from './pages/Dispatch'
import Quotations from './pages/Quotations'
import DataBackup from './pages/DataBackup'
import Reminders from './pages/Reminders'
import Calendar from './pages/Calendar'
import Reports from './pages/Reports'
import Admin from './pages/Admin'
import QuotePrint from './pages/QuotePrint'
import { AuthLinkPassword } from './components/PasswordDialog'
import QuickBooking from './pages/QuickBooking'
import Quarantine from './pages/Quarantine'
import PortFees from './pages/PortFees'

/** U3: New Booking = form ngắn; ?full=1 = form đầy đủ như trước */
function NewBooking() {
  const [p] = useSearchParams()
  return p.get('full') ? <BookingForm /> : <QuickBooking />
}

/** Dang 22/12: laptop dùng chung một màn hình cho Tổng quan, danh sách, chi tiết, New Booking và Sửa booking (BookingBoard);
 *  điện thoại giữ các trang riêng như cũ. Cùng một component ở mọi route nên mở / đóng booking không tải lại bảng. */
function Home() {
  const wide = useWide()
  const { id } = useParams()
  const { pathname } = useLocation()
  const [p] = useSearchParams()
  const form = pathname === '/bookings/new' || pathname.endsWith('/edit')
  if (wide && !(form && p.get('full'))) return <BookingBoard />
  if (form) return <NewBooking />
  if (pathname === '/') return <Dashboard />
  return id ? <BookingDetail /> : <BookingList />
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
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/kiem-dich" element={<Quarantine />} />
        <Route path="/phi-cang" element={<PortFees />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/quotations" element={<Quotations />} />
        <Route path="/data" element={<DataBackup />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}
