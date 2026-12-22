import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom'
import Layout from './components/Layout'
import { Loading } from './components/ui'
import { useAuth } from './lib/auth'
import { isConfigured, supabase } from './lib/supabase'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Bookings from './pages/Bookings'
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
        <Route path="/" element={<Dashboard />} />
        {/* Dang 22/12: một route cho danh sách + chi tiết, để laptop chia đôi không tải lại danh sách khi chọn booking */}
        <Route path="/bookings/:id?" element={<Bookings />} />
        <Route path="/bookings/new" element={<NewBooking />} />
        <Route path="/bookings/:id/edit" element={<NewBooking />} />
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
