import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './lib/auth'
import { isConfigured, supabase } from './lib/supabase'
import Login from './pages/Login'
import BookingList from './pages/BookingList'
import BookingForm from './pages/BookingForm'
import ImportPage from './pages/ImportPage'

export default function App() {
  const { session, loading } = useAuth()

  if (!isConfigured)
    return (
      <div className="center-box card">
        <h2>Setup needed</h2>
        <p>
          Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> (see <code>.env.example</code>)
          and restart.
        </p>
      </div>
    )
  if (loading) return <div className="center-box muted">Loading…</div>
  if (!session) return <Login />

  const env = import.meta.env.VITE_APP_ENV
  return (
    <>
      <header className="topbar">
        <div className="brand">
          Logistics Assistant
          {env && env !== 'production' && <span className="env-badge">{env}</span>}
        </div>
        <nav>
          <NavLink to="/bookings" end>Bookings</NavLink>
          <NavLink to="/bookings/new">+ New</NavLink>
          <NavLink to="/import">Import</NavLink>
          <button className="link" onClick={() => supabase.auth.signOut()} title={session.user.email ?? ''}>
            Sign out
          </button>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/bookings" element={<BookingList />} />
          <Route path="/bookings/new" element={<BookingForm />} />
          <Route path="/bookings/:id" element={<BookingForm />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="*" element={<Navigate to="/bookings" replace />} />
        </Routes>
      </main>
    </>
  )
}
